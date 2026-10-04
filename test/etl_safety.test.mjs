/**
 * TRUFOCUS STUDIO ERP — PHASE 3A AUTOMATED ETL SAFETY & RECONCILIATION TEST SUITE
 * 
 * Verifies ETL-01 through ETL-10:
 * - ETL-01: Deterministic output across multiple runs
 * - ETL-02: Snapshot checksum stability and tamper detection
 * - ETL-03: Exact duplicate customer detection
 * - ETL-04: Ambiguous customer isolation (strictly no automatic merge)
 * - ETL-05: Orphan work order detection
 * - ETL-06: Financial totals reconciliation
 * - ETL-07: Financial discrepancy reported without silent modification
 * - ETL-08: Document deduplication by SHA-256
 * - ETL-09: Legacy Firestore write guard blocks all mutations
 * - ETL-10: Legacy LocalStorage write guard blocks all mutations
 */

import assert from 'assert';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import { runDryRunEtl } from '../server/etl/runEtl.js';
import { loadSnapshot, computeSha256, createSnapshot, SnapshotIntegrityError } from '../server/etl/snapshotManager.js';
import { normalizeCustomers, normalizePhone } from '../server/etl/customerNormalizer.js';
import { mapWorkOrders } from '../server/etl/workOrderMapper.js';
import { reconcileFinances } from '../server/etl/financialReconciler.js';
import { buildDocumentInventory } from '../server/etl/documentInventory.js';
import {
  createReadOnlyFirestoreProxy,
  createReadOnlyLocalStorageProxy,
  LegacyWriteForbiddenError,
  guardMetrics
} from '../server/etl/legacyGuard.js';

console.log('================================================================');
console.log('TRUFOCUS STUDIO ERP — PHASE 3A AUTOMATED ETL SAFETY TEST SUITE');
console.log('Validating: Legacy Extraction, Data Quality, Safety & Reconciliation');
console.log('================================================================\n');

const testResults = [];

function recordTest(id, name, passed, details = '') {
  testResults.push({ id, name, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`[${id}] ${status}: ${name}`);
  if (details) console.log(`       Details: ${details}`);
}

async function runAllTests() {
  const snapshotFile = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json');

  // -------------------------------------------------------------
  // ETL-01: Same snapshot produces identical output (determinism)
  // -------------------------------------------------------------
  try {
    const fixedTs = '2026-10-03T12:00:00.000Z';
    const runA = await runDryRunEtl({ snapshotPath: snapshotFile, runId: 'det-test-run', fixedTimestamp: fixedTs });
    const runB = await runDryRunEtl({ snapshotPath: snapshotFile, runId: 'det-test-run', fixedTimestamp: fixedTs });

    assert.strictEqual(runA.stagingSha256, runB.stagingSha256, 'Staging file checksum must match identically');
    assert.strictEqual(runA.entitiesSha256, runB.entitiesSha256, 'Entities SHA-256 must match identically');
    assert.strictEqual(
      runA.result.quality_summary.canonical_financial_sha256,
      runB.result.quality_summary.canonical_financial_sha256,
      'Financial checksum must match identically'
    );

    recordTest(
      'ETL-01',
      'Same snapshot produces identical output (determinism)',
      true,
      `Entities SHA-256: ${runA.entitiesSha256.slice(0, 16)}... | Checksum: ${runA.stagingSha256.slice(0, 16)}...`
    );
  } catch (err) {
    recordTest('ETL-01', 'Same snapshot produces identical output (determinism)', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-02: Snapshot checksum remains stable & detects tampering
  // -------------------------------------------------------------
  try {
    const snap = loadSnapshot(snapshotFile);
    assert.ok(snap.sha256, 'Snapshot must have sha256');
    assert.strictEqual(typeof snap.sha256, 'string');
    assert.strictEqual(snap.sha256.length, 64);

    // Test tamper detection with corrupted snapshot
    const corruptedSnap = JSON.parse(JSON.stringify(snap));
    // Corrupt one data field
    corruptedSnap.payload.collections.work_orders[0].data[0].customer_name = 'TAMPERED_NAME';

    const tempCorruptedPath = path.resolve(process.cwd(), 'data/snapshots/temp_corrupted_test.json');
    fs.writeFileSync(tempCorruptedPath, JSON.stringify(corruptedSnap), 'utf8');

    let detectedTamper = false;
    try {
      loadSnapshot(tempCorruptedPath);
    } catch (err) {
      if (err instanceof SnapshotIntegrityError || err.code === 'SNAPSHOT_INTEGRITY_MISMATCH') {
        detectedTamper = true;
      }
    } finally {
      if (fs.existsSync(tempCorruptedPath)) fs.unlinkSync(tempCorruptedPath);
    }

    assert.ok(detectedTamper, 'Tampered snapshot payload must be detected and rejected');
    recordTest(
      'ETL-02',
      'Snapshot checksum remains stable and detects payload tampering',
      true,
      `Verified authentic SHA-256 (${snap.sha256.slice(0, 16)}...) and blocked tampered snapshot`
    );
  } catch (err) {
    recordTest('ETL-02', 'Snapshot checksum remains stable', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-03: Customer exact duplicate detected
  // -------------------------------------------------------------
  try {
    const candidateWorkOrders = [
      { id: 'wo-101', customer_name: 'Rahul Sharma', mobile: '+91 98765 43210', email: 'rahul@example.com', city: 'Bangalore' },
      { id: 'wo-102', customer_name: 'Rahul Sharma', mobile: '9876543210', email: 'rahul@example.com', city: 'Bangalore' }
    ];

    const norm = normalizeCustomers({ workOrders: candidateWorkOrders });
    assert.strictEqual(norm.metrics.exact_matches, 1, 'Second occurrence must be classified as EXACT_MATCH');
    assert.strictEqual(norm.customers.length, 1, 'Only 1 unique customer entity should be created');
    assert.strictEqual(norm.customers[0].source_references.length, 2, 'Customer should link both source work orders');

    recordTest(
      'ETL-03',
      'Customer exact duplicate detected',
      true,
      `2 source records matched to 1 normalized customer entity via phone 9876543210`
    );
  } catch (err) {
    recordTest('ETL-03', 'Customer exact duplicate detected', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-04: Ambiguous customer is not automatically merged
  // -------------------------------------------------------------
  try {
    // Two customers with exact same name but completely different phone numbers (like legacy Maseeha)
    const candidates = [
      { id: 'wo-201', customer_name: 'Maseeha', mobile: '9535408514', email: null },
      { id: 'wo-202', customer_name: 'Maseeha', mobile: '7204031353', email: null }
    ];

    const norm = normalizeCustomers({ workOrders: candidates });
    assert.strictEqual(norm.metrics.ambiguous, 1, 'Must record 1 ambiguous match');
    assert.strictEqual(norm.customers.length, 2, 'Ambiguous customers must NOT be merged; 2 records required');
    const ambiguousCustomer = norm.customers.find(c => c.classification === 'AMBIGUOUS');
    assert.ok(ambiguousCustomer, 'One of the customer records must have AMBIGUOUS classification');
    assert.ok(ambiguousCustomer.ambiguity_flag, 'ambiguity_flag must be true');

    recordTest(
      'ETL-04',
      'Ambiguous customer is not automatically merged',
      true,
      `Conflicting phones for 'Maseeha' (9535408514 vs 7204031353) safely preserved as 2 distinct records`
    );
  } catch (err) {
    recordTest('ETL-04', 'Ambiguous customer is not automatically merged', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-05: Orphan Work Order detected
  // -------------------------------------------------------------
  try {
    const rawOrders = [
      { id: 'wo-valid-01', customer_name: 'Valid Customer', mobile: '9845012345' },
      { id: 'wo-orphan-02', customer_name: null, mobile: null } // No phone, no name
    ];

    // Resolver with only valid customer
    const mockResolver = {
      getCustomerForWorkOrder: (id) => id === 'wo-valid-01' ? { id: 'cust-valid-01' } : null,
      getCustomerByPhone: (p) => p === '9845012345' ? { id: 'cust-valid-01' } : null
    };

    const mapped = mapWorkOrders({ rawWorkOrders: rawOrders, customerResolver: mockResolver });
    assert.strictEqual(mapped.metrics.orphan_orders, 1, 'Must count 1 orphan order');
    assert.strictEqual(mapped.anomalies.length, 1, 'Must log 1 anomaly for orphan order');
    assert.strictEqual(mapped.anomalies[0].type, 'ORPHAN_WORK_ORDER');
    assert.strictEqual(mapped.workOrders[1].is_orphan, true);

    recordTest(
      'ETL-05',
      'Orphan Work Order detected',
      true,
      `Identified orphan order wo-orphan-02 without valid customer linkage`
    );
  } catch (err) {
    recordTest('ETL-05', 'Orphan Work Order detected', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-06: Financial totals reconcile where expected
  // -------------------------------------------------------------
  try {
    const orders = [
      {
        id: 'wo-clean-01',
        work_order_number: 'WO-CLEAN-01',
        payment: {
          package_amount: 50000,
          discount_amount: 5000,
          gst_amount: 8100, // 45000 * 18%
          net_amount: 53100,
          amount_received: 20000,
          balance_amount: 33100,
          ledger: [
            { id: 'led-1', amount: 10000, payment_date: '2026-08-01' },
            { id: 'led-2', amount: 10000, payment_date: '2026-08-02' }
          ]
        }
      }
    ];

    const fin = reconcileFinances({ workOrders: orders });
    assert.strictEqual(fin.portfolio.portfolio_reconciles, true, 'Portfolio must reconcile cleanly');
    assert.strictEqual(fin.portfolio.total_invoiced, '53100.00');
    assert.strictEqual(fin.portfolio.total_ledger_received, '20000.00');
    assert.strictEqual(fin.portfolio.total_reported_balance, '33100.00');
    assert.strictEqual(fin.anomalies.length, 0, 'Clean financial dataset must have 0 anomalies');
    assert.ok(fin.canonical_financial_sha256, 'Must generate canonical financial checksum');

    recordTest(
      'ETL-06',
      'Financial totals reconcile where expected',
      true,
      `Invoiced (53100.00) - Received (20000.00) = Balance (33100.00) [Checksum: ${fin.canonical_financial_sha256.slice(0, 16)}...]`
    );
  } catch (err) {
    recordTest('ETL-06', 'Financial totals reconcile where expected', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-07: Financial discrepancy reported rather than silently corrected
  // -------------------------------------------------------------
  try {
    const ordersWithDiscrepancy = [
      {
        id: 'wo-bad-01',
        work_order_number: 'WO-BAD-01',
        payment: {
          package_amount: 50000,
          discount_amount: 0,
          gst_amount: 0,
          net_amount: 50000,
          amount_received: 30000, // Discrepancy! Reported 30000, but ledger only has 20000
          balance_amount: 20000,
          ledger: [
            { id: 'led-1', amount: 20000, payment_date: '2026-08-01' }
          ]
        }
      }
    ];

    const fin = reconcileFinances({ workOrders: ordersWithDiscrepancy });
    assert.ok(fin.anomalies.length > 0, 'Discrepancy must generate anomaly reports');
    const ledgerMismatch = fin.anomalies.find(a => a.type === 'FINANCIAL_LEDGER_RECEIPT_MISMATCH');
    assert.ok(ledgerMismatch, 'Must detect FINANCIAL_LEDGER_RECEIPT_MISMATCH');
    assert.strictEqual(ledgerMismatch.severity, 'CRITICAL');
    assert.strictEqual(ledgerMismatch.delta, '10000.00');

    // Strict Invariant: numbers were NOT silently corrected in the source or reported output
    assert.strictEqual(fin.portfolio.total_reported_received, '30000.00');
    assert.strictEqual(fin.portfolio.total_ledger_received, '20000.00');

    recordTest(
      'ETL-07',
      'Financial discrepancy reported rather than silently corrected',
      true,
      `Reported 10000.00 ledger receipt mismatch with severity CRITICAL without modifying data`
    );
  } catch (err) {
    recordTest('ETL-07', 'Financial discrepancy reported rather than silently corrected', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-08: Document duplicate detected by SHA-256
  // -------------------------------------------------------------
  try {
    const sampleImagePngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const testProfile = {
      id: 'prof-01',
      logo_url: sampleImagePngBase64,
      dark_logo_url: sampleImagePngBase64 // identical binary
    };

    const docResult = buildDocumentInventory({ businessProfile: testProfile });
    assert.strictEqual(docResult.metrics.total_binary_assets, 2, '2 binary assets cataloged');
    assert.strictEqual(docResult.metrics.unique_binary_assets, 1, '1 unique asset by SHA-256');
    assert.strictEqual(docResult.metrics.duplicate_binary_assets, 1, '1 duplicate asset detected');
    assert.strictEqual(docResult.binary_assets[1].is_duplicate, true);
    assert.strictEqual(docResult.binary_assets[0].sha256, docResult.binary_assets[1].sha256);

    recordTest(
      'ETL-08',
      'Document duplicate detected by SHA-256',
      true,
      `Identical binary payload detected across logo_url and dark_logo_url (SHA: ${docResult.binary_assets[0].sha256.slice(0, 16)}...)`
    );
  } catch (err) {
    recordTest('ETL-08', 'Document duplicate detected by SHA-256', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-09: Zero Firestore write operations occur (write guard blocks writes)
  // -------------------------------------------------------------
  try {
    guardMetrics.reset();
    const mockFirestore = {
      getDoc: async () => ({ exists: () => true, data: () => ({ name: 'test' }) }),
      setDoc: async () => {},
      updateDoc: async () => {},
      deleteDoc: async () => {}
    };

    const guardedFirestore = createReadOnlyFirestoreProxy(mockFirestore);

    // Verify read works
    await guardedFirestore.getDoc();

    // Verify mutations are blocked
    let blockedOps = 0;
    const mutatingCalls = [
      () => guardedFirestore.setDoc({}),
      () => guardedFirestore.updateDoc({}),
      () => guardedFirestore.deleteDoc({})
    ];

    for (const call of mutatingCalls) {
      try {
        call();
      } catch (err) {
        if (err instanceof LegacyWriteForbiddenError && err.code === 'LEGACY_WRITE_FORBIDDEN') {
          blockedOps++;
        }
      }
    }

    assert.strictEqual(blockedOps, 3, 'All 3 Firestore mutation operations must be blocked');
    const metrics = guardMetrics.getMetrics();
    assert.strictEqual(metrics.writeOperationsBlocked, 3);
    assert.strictEqual(metrics.readOperations, 1);

    recordTest(
      'ETL-09',
      'Zero Firestore write operations occur (write guard blocks writes)',
      true,
      `Read operations allowed; setDoc, updateDoc, and deleteDoc successfully blocked by guard`
    );
  } catch (err) {
    recordTest('ETL-09', 'Zero Firestore write operations occur', false, err.message);
  }

  // -------------------------------------------------------------
  // ETL-10: Zero LocalStorage mutation occurs (write guard blocks writes)
  // -------------------------------------------------------------
  try {
    guardMetrics.reset();
    const mockStorage = {
      'trufocus_crm_work_orders_v1': '[{"id":"wo-1"}]'
    };

    const guardedStorage = createReadOnlyLocalStorageProxy(mockStorage);

    // Verify read works
    const readVal = guardedStorage.getItem('trufocus_crm_work_orders_v1');
    assert.ok(readVal, 'Should read from localStorage proxy');

    // Verify mutations are blocked
    let blockedStorageOps = 0;
    const storageMutations = [
      () => guardedStorage.setItem('key', 'val'),
      () => guardedStorage.removeItem('key'),
      () => guardedStorage.clear()
    ];

    for (const mutate of storageMutations) {
      try {
        mutate();
      } catch (err) {
        if (err instanceof LegacyWriteForbiddenError) {
          blockedStorageOps++;
        }
      }
    }

    // Direct assignment blocking
    try {
      guardedStorage['new_key'] = 'val';
    } catch (err) {
      if (err instanceof LegacyWriteForbiddenError) {
        blockedStorageOps++;
      }
    }

    assert.strictEqual(blockedStorageOps, 4, 'All 4 LocalStorage mutation attempts must be blocked');
    const metrics = guardMetrics.getMetrics();
    assert.strictEqual(metrics.writeOperationsBlocked, 4);

    recordTest(
      'ETL-10',
      'Zero LocalStorage mutation occurs (write guard blocks writes)',
      true,
      `getItem allowed; setItem, removeItem, clear, and direct property set blocked by guard`
    );
  } catch (err) {
    recordTest('ETL-10', 'Zero LocalStorage mutation occurs', false, err.message);
  }

  // Reset guard metrics after tests
  guardMetrics.reset();

  // Print Summary
  console.log('\n================================================================');
  console.log('PHASE 3A ETL SAFETY TEST EXECUTION SUMMARY');
  console.log('================================================================');
  const passedCount = testResults.filter(t => t.passed).length;
  const failedCount = testResults.filter(t => !t.passed).length;
  console.log(`Total Scenarios Tested : ${testResults.length}`);
  console.log(`Scenarios Passed       : ${passedCount}`);
  console.log(`Scenarios Failed       : ${failedCount}`);
  console.log(`Pass Rate              : ${((passedCount / testResults.length) * 100).toFixed(1)}%`);
  console.log('================================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runAllTests().catch(err => {
  console.error('[UNHANDLED TEST RUNNER ERROR]', err);
  process.exit(1);
});
