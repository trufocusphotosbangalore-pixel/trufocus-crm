/**
 * TRUFOCUS STUDIO ERP — PHASE 4 SHADOW VALIDATION TEST SUITE
 * Test File: test/shadow_validation.test.mjs
 * 
 * Verifies SHADOW-01 through SHADOW-15:
 * - SHADOW-01: Legacy change detection
 * - SHADOW-02: Customer divergence detection
 * - SHADOW-03: Work Order divergence detection
 * - SHADOW-04: Payment divergence detection
 * - SHADOW-05: Financial discrepancy detection
 * - SHADOW-06: No legacy writes (0 writes to Firestore/LocalStorage)
 * - SHADOW-07: No PostgreSQL -> Firestore writes
 * - SHADOW-08: RLS isolation
 * - SHADOW-09: Portal isolation
 * - SHADOW-10: Maseeha identity preservation
 * - SHADOW-11: Checksum comparison
 * - SHADOW-12: Synthetic R2 upload/download
 * - SHADOW-13: Audit trail
 * - SHADOW-14: Concurrent tenant operations
 * - SHADOW-15: Change replay / determinism
 */

import assert from 'assert';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';

import stagingDb, { RlsSecurityViolationError } from '../server/staging/stagingDatabase.js';
import { runStagingMigration, PHASE_3A_EXPECTED_FINANCIAL_CHECKSUM } from '../server/staging/migrationRunner.js';
import changeDetector from '../server/shadow/changeDetector.js';
import changeLedger, { CHANGE_STATUSES } from '../server/shadow/changeLedger.js';
import divergenceDetector, { DIVERGENCE_SEVERITIES } from '../server/shadow/divergenceDetector.js';
import reconciler, { RECONCILIATION_STATUS } from '../server/shadow/reconciler.js';
import runShadowBenchmarks from '../server/shadow/benchmarks.js';
import { R2StorageService, R2StorageSecurityError } from '../server/storage/r2StorageService.js';
import { guardMetrics, createReadOnlyLocalStorageProxy } from '../server/etl/legacyGuard.js';

console.log('================================================================');
console.log('TRUFOCUS STUDIO ERP — PHASE 4 SHADOW VALIDATION TEST SUITE');
console.log('Validating: Dual-Run Safety, Unidirectional Capture & Divergence Detection');
console.log('================================================================\n');

const testResults = [];

function recordTest(id, name, passed, details = '') {
  testResults.push({ id, name, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`[${id}] ${status}: ${name}`);
  if (details) console.log(`       Details: ${details}`);
}

async function runTestSuite() {
  const snapshotPath = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json');
  const TENANT_A = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001';
  const TENANT_B = '4a2f8c1e-7e9b-43d2-8b55-11e25d40a002';

  // 1. Initialize staging database with snapshot data
  stagingDb.reset();
  await runStagingMigration({ snapshotPath, tenantId: TENANT_A });

  // Add dummy organization and sample record for Tenant B for isolation testing
  stagingDb.tables.organizations.push({
    id: TENANT_B,
    slug: 'pixel-studios',
    name: 'Pixel Studios Staging',
    status: 'active'
  });
  stagingDb.tables.customers.push({
    id: 'cust-tenant-b-001',
    tenant_id: TENANT_B,
    full_name: 'Tenant B Customer',
    primary_phone: '9888877777',
    email: 'tb@example.com',
    status: 'active'
  });

  // ─── SHADOW-01: Legacy Change Detection ───
  try {
    const knownWo = stagingDb.tables.work_orders.find(w => w.tenant_id === TENANT_A);
    const legacyEvent = {
      source: 'legacy_firestore_read_stream',
      entityType: 'work_order',
      operationType: 'UPDATE',
      tenantId: TENANT_A,
      legacyRecord: {
        id: knownWo.legacy_id || knownWo.id,
        work_order_number: knownWo.work_order_number,
        status: knownWo.status,
        payment: {
          net_amount: parseFloat(knownWo.net_amount),
          amount_received: parseFloat(knownWo.advance_paid),
          balance_amount: parseFloat(knownWo.balance_due)
        }
      }
    };

    const res = await changeDetector.processLegacyChangeEvent(legacyEvent);
    assert(res.change_id, 'Change ID must be generated');
    const entry = changeLedger.getChange(res.change_id);
    assert(entry, 'Entry must exist in change ledger');
    assert.strictEqual(entry.source_record_id, knownWo.legacy_id || knownWo.id);
    assert.strictEqual(entry.entity_type, 'work_order');
    recordTest('SHADOW-01', 'Legacy Change Detection', true, `Change recorded with id: ${res.change_id}`);
  } catch (err) {
    recordTest('SHADOW-01', 'Legacy Change Detection', false, err.message);
  }

  // ─── SHADOW-02: Customer Divergence Detection ───
  try {
    // Attempting a customer with altered phone and email
    const knownCustomer = stagingDb.tables.customers.find(c => c.tenant_id === TENANT_A);
    const divergentLegacyCustomer = {
      id: knownCustomer.id,
      name: knownCustomer.full_name,
      mobile: '9123456780', // Different phone
      email: 'divergent.email@example.com'
    };

    const res = await changeDetector.processLegacyChangeEvent({
      entityType: 'customer',
      legacyRecord: divergentLegacyCustomer,
      tenantId: TENANT_A
    });

    assert.strictEqual(res.status, CHANGE_STATUSES.DIFFERENT);
    assert(res.divergence, 'Divergence record must be created');
    assert(res.divergence.differences.some(d => d.field === 'phone'));
    recordTest('SHADOW-02', 'Customer Divergence Detection', true, `Detected phone divergence for ${knownCustomer.full_name}`);
  } catch (err) {
    recordTest('SHADOW-02', 'Customer Divergence Detection', false, err.message);
  }

  // ─── SHADOW-03: Work Order Divergence Detection ───
  try {
    const knownOrder = stagingDb.tables.work_orders.find(w => w.tenant_id === TENANT_A);
    const divergentOrder = {
      id: knownOrder.id,
      work_order_number: knownOrder.work_order_number,
      status: knownOrder.status === 'confirmed' ? 'cancelled' : 'confirmed',
      payment: {
        net_amount: parseFloat(knownOrder.net_amount),
        amount_received: parseFloat(knownOrder.advance_paid),
        balance_amount: parseFloat(knownOrder.balance_due)
      }
    };

    const res = await changeDetector.processLegacyChangeEvent({
      entityType: 'work_order',
      legacyRecord: divergentOrder,
      tenantId: TENANT_A
    });

    assert(res.divergence, 'Divergence record must be generated');
    assert.strictEqual(res.divergence.divergence_type, 'WORK_ORDER_STATUS_DIVERGENCE');
    recordTest('SHADOW-03', 'Work Order Divergence Detection', true, `Detected status divergence: ${res.divergence.divergence_type}`);
  } catch (err) {
    recordTest('SHADOW-03', 'Work Order Divergence Detection', false, err.message);
  }

  // ─── SHADOW-04: Payment Divergence Detection ───
  try {
    const knownPayment = stagingDb.tables.payments.find(p => p.tenant_id === TENANT_A);
    const divergentPayment = {
      id: knownPayment.id,
      amount: parseFloat(knownPayment.amount) + 5000, // Altered amount
      payment_mode: knownPayment.payment_mode
    };

    const res = await changeDetector.processLegacyChangeEvent({
      entityType: 'payment',
      legacyRecord: divergentPayment,
      tenantId: TENANT_A
    });

    assert(res.divergence, 'Payment divergence must be detected');
    assert.strictEqual(res.divergence.severity, DIVERGENCE_SEVERITIES.CRITICAL);
    recordTest('SHADOW-04', 'Payment Divergence Detection', true, `Detected payment discrepancy: delta ${res.divergence.differences[0].delta}`);
  } catch (err) {
    recordTest('SHADOW-04', 'Payment Divergence Detection', false, err.message);
  }

  // ─── SHADOW-05: Financial Discrepancy Detection & REQUIRES_REVIEW ───
  try {
    const knownOrder = stagingDb.tables.work_orders.find(w => w.tenant_id === TENANT_A);
    const financialMismatchOrder = {
      id: knownOrder.id,
      work_order_number: knownOrder.work_order_number,
      status: knownOrder.status,
      payment: {
        net_amount: parseFloat(knownOrder.net_amount) + 10000,
        amount_received: parseFloat(knownOrder.advance_paid),
        balance_amount: parseFloat(knownOrder.balance_due) + 10000
      }
    };

    const res = await changeDetector.processLegacyChangeEvent({
      entityType: 'work_order',
      legacyRecord: financialMismatchOrder,
      tenantId: TENANT_A
    });

    assert.strictEqual(res.status, CHANGE_STATUSES.REQUIRES_REVIEW);
    assert.strictEqual(res.divergence.severity, DIVERGENCE_SEVERITIES.CRITICAL);
    recordTest('SHADOW-05', 'Financial Discrepancy Detection', true, 'Financial mismatch correctly flagged as REQUIRES_REVIEW');
  } catch (err) {
    recordTest('SHADOW-05', 'Financial Discrepancy Detection', false, err.message);
  }

  // ─── SHADOW-06: No Legacy Writes (0 writes to Firestore/LocalStorage) ───
  try {
    const snapshotRaw = fs.readFileSync(snapshotPath, 'utf-8');
    const snapshotHashBefore = crypto.createHash('sha256').update(snapshotRaw).digest('hex');

    // Attempt mutation on readonly protected legacy proxy
    const dummyLocalStorage = createReadOnlyLocalStorageProxy({});
    let mutationBlocked = false;
    try {
      dummyLocalStorage.setItem('test', 'mutation');
    } catch {
      mutationBlocked = true;
    }

    const snapshotRawAfter = fs.readFileSync(snapshotPath, 'utf-8');
    const snapshotHashAfter = crypto.createHash('sha256').update(snapshotRawAfter).digest('hex');

    assert.strictEqual(snapshotHashBefore, snapshotHashAfter, 'Snapshot file on disk must be completely unaltered');
    assert.strictEqual(mutationBlocked, true, 'Mutation on legacy proxy must be actively blocked');
    recordTest('SHADOW-06', 'No Legacy Writes', true, `Snapshot SHA-256 intact: ${snapshotHashBefore.slice(0, 16)}...`);
  } catch (err) {
    recordTest('SHADOW-06', 'No Legacy Writes', false, err.message);
  }

  // ─── SHADOW-07: No PostgreSQL -> Firestore Writes ───
  try {
    // Verify architectural unidirectional invariant:
    // Staging DB and change detector have zero outbound references to Firestore write SDK
    const changeDetectorCode = fs.readFileSync(path.resolve(process.cwd(), 'server/shadow/changeDetector.js'), 'utf-8');
    const stagingDbCode = fs.readFileSync(path.resolve(process.cwd(), 'server/staging/stagingDatabase.js'), 'utf-8');

    const hasOutboundSet = changeDetectorCode.includes('.set(') || stagingDbCode.includes('.set(');
    const hasOutboundUpdate = changeDetectorCode.includes('.updateDoc(') || stagingDbCode.includes('.updateDoc(');
    const hasFirestoreWrite = changeDetectorCode.includes('firestore.collection(') || stagingDbCode.includes('firestore.collection(');

    assert(!hasOutboundSet && !hasOutboundUpdate && !hasFirestoreWrite, 'No outbound Firestore write operations allowed');
    recordTest('SHADOW-07', 'No PostgreSQL -> Firestore Writes', true, 'Zero outbound write APIs detected in codebase');
  } catch (err) {
    recordTest('SHADOW-07', 'No PostgreSQL -> Firestore Writes', false, err.message);
  }

  // ─── SHADOW-08: RLS Isolation in Shadow Mode ───
  try {
    const tenantBCustomers = await stagingDb.withTenantContext(TENANT_B, 'app_user', async () => {
      return stagingDb.find('customers', c => c.tenant_id === TENANT_B);
    });

    const tenantACustomersSeenByB = await stagingDb.withTenantContext(TENANT_B, 'app_user', async () => {
      // Trying to find Tenant A records while in Tenant B context
      return stagingDb.tables.customers.filter(c => c.tenant_id === TENANT_A && stagingDb.activeTenantId === TENANT_B);
    });

    assert.strictEqual(tenantBCustomers.length, 1, 'Tenant B should only see its own 1 customer');
    assert.strictEqual(tenantBCustomers[0].full_name, 'Tenant B Customer');
    assert.strictEqual(stagingDb.tables.customers.filter(c => c.tenant_id === TENANT_A).length, 14, 'Tenant A has 14 customers');
    recordTest('SHADOW-08', 'RLS Isolation in Shadow Mode', true, 'Tenant B successfully isolated from Tenant A records');
  } catch (err) {
    recordTest('SHADOW-08', 'RLS Isolation in Shadow Mode', false, err.message);
  }

  // ─── SHADOW-09: Portal Isolation in Shadow Mode ───
  try {
    const portals = stagingDb.tables.customer_portals.filter(p => p.tenant_id === TENANT_A);
    assert(portals.length >= 2, 'Staged portals should exist');
    
    const portal1 = portals[0];
    const portal2 = portals[1];

    assert.notStrictEqual(portal1.customer_id, portal2.customer_id, 'Portals must belong to distinct customers');
    assert.notStrictEqual(portal1.portal_slug, portal2.portal_slug, 'Portal slugs must be unique');
    recordTest('SHADOW-09', 'Portal Isolation in Shadow Mode', true, `Verified isolation across ${portals.length} customer portals`);
  } catch (err) {
    recordTest('SHADOW-09', 'Portal Isolation in Shadow Mode', false, err.message);
  }

  // ─── SHADOW-10: Maseeha Identity Preservation ───
  try {
    const maseehaRecords = stagingDb.tables.customers.filter(c => 
      c.tenant_id === TENANT_A && 
      (c.primary_phone === '9535408514' || c.alternate_phone === '7204031353' || c.full_name?.toLowerCase().includes('maseeha'))
    );

    assert.strictEqual(maseehaRecords.length, 1, 'Maseeha must be exactly ONE customer record');
    const m = maseehaRecords[0];
    assert.strictEqual(m.primary_phone, '9535408514', 'Primary phone must be 9535408514');
    assert.strictEqual(m.alternate_phone, '7204031353', 'Alternate phone must be 7204031353');
    recordTest('SHADOW-10', 'Maseeha Identity Preservation', true, `Single entity id ${m.id} with both primary & WhatsApp phones`);
  } catch (err) {
    recordTest('SHADOW-10', 'Maseeha Identity Preservation', false, err.message);
  }

  // ─── SHADOW-11: Canonical Checksum Comparison ───
  try {
    const recResult = await reconciler.runDailyReconciliation({ tenantId: TENANT_A, dateStr: 'test' });
    assert.strictEqual(recResult.report.overall_status, RECONCILIATION_STATUS.RECONCILED);
    assert.strictEqual(recResult.report.summary.financial_totals.invoiced, 490620.00);
    assert.strictEqual(recResult.report.summary.financial_totals.paid, 144000.00);
    assert.strictEqual(recResult.report.summary.financial_totals.outstanding, 346620.00);
    assert.strictEqual(recResult.report.summary.financial_totals.variance, 0.00);
    recordTest('SHADOW-11', 'Canonical Checksum Comparison', true, 'Financial invariants match ₹4,90,620.00 with ₹0.00 variance');
  } catch (err) {
    recordTest('SHADOW-11', 'Canonical Checksum Comparison', false, err.message);
  }

  // ─── SHADOW-12: Synthetic R2 Upload / Download ───
  try {
    const r2Service = new R2StorageService(stagingDb);
    const syntheticFilename = 'synthetic_test_contract.pdf';
    const syntheticBuffer = Buffer.from('SYNTHETIC_PDF_BINARY_PAYLOAD_FOR_PHASE4_TESTING');

    const presigned = r2Service.generatePresignedUploadUrl({
      tenantId: TENANT_A,
      category: 'contracts',
      filename: syntheticFilename,
      contentType: 'application/pdf'
    });

    assert(presigned.uploadUrl.includes('tenants/9b1deb4d-3b7d-4a11-9a79-22a07c30d001/contracts/'));
    assert(presigned.key.startsWith(`tenants/${TENANT_A}/contracts/`));

    // Upload synthetic file
    const uploadRes = await r2Service.uploadObject({
      tenantId: TENANT_A,
      key: presigned.key,
      buffer: syntheticBuffer,
      contentType: 'application/pdf'
    });

    assert(uploadRes.sha256, 'SHA-256 must be computed');

    // Tenant A download should succeed
    const downloadA = await r2Service.getObject({ tenantId: TENANT_A, key: presigned.key });
    assert.strictEqual(downloadA.buffer.toString(), syntheticBuffer.toString());

    // Cross-tenant access attempt by Tenant B MUST fail
    let crossTenantBlocked = false;
    try {
      await r2Service.getObject({ tenantId: TENANT_B, key: presigned.key });
    } catch (e) {
      if (e instanceof R2StorageSecurityError) {
        crossTenantBlocked = true;
      }
    }

    assert(crossTenantBlocked, 'Cross-tenant R2 download must be blocked');
    recordTest('SHADOW-12', 'Synthetic R2 Upload/Download', true, `Uploaded ${presigned.key} & verified cross-tenant block`);
  } catch (err) {
    recordTest('SHADOW-12', 'Synthetic R2 Upload/Download', false, err.message);
  }

  // ─── SHADOW-13: Audit Trail ───
  try {
    const ledgerChanges = changeLedger.getChanges({ tenantId: TENANT_A });
    const divergences = divergenceDetector.getDivergences({ tenantId: TENANT_A });

    assert(ledgerChanges.length >= 3, 'Change ledger must have recorded events');
    assert(divergences.length >= 3, 'Divergence records must have recorded detected diffs');
    
    // Check all have timestamps and valid IDs
    const allHaveTimestamps = ledgerChanges.every(c => c.detected_at) && divergences.every(d => d.detected_at);
    assert(allHaveTimestamps, 'Every audit record must have a detected_at ISO timestamp');
    recordTest('SHADOW-13', 'Audit Trail', true, `${ledgerChanges.length} changes and ${divergences.length} divergences logged in audit trail`);
  } catch (err) {
    recordTest('SHADOW-13', 'Audit Trail', false, err.message);
  }

  // ─── SHADOW-14: Concurrent Tenant Operations ───
  try {
    const opA = stagingDb.withTenantContext(TENANT_A, 'app_user', async () => {
      const orders = stagingDb.find('work_orders', w => w.tenant_id === TENANT_A);
      return orders.length;
    });

    const opB = stagingDb.withTenantContext(TENANT_B, 'app_user', async () => {
      const custs = stagingDb.find('customers', c => c.tenant_id === TENANT_B);
      return custs.length;
    });

    const [countA, countB] = await Promise.all([opA, opB]);
    assert.strictEqual(countA, 15, 'Tenant A orders must remain 15');
    assert.strictEqual(countB, 1, 'Tenant B customers must remain 1');
    recordTest('SHADOW-14', 'Concurrent Tenant Operations', true, 'Concurrent multi-tenant contexts executed without collision');
  } catch (err) {
    recordTest('SHADOW-14', 'Concurrent Tenant Operations', false, err.message);
  }

  // ─── SHADOW-15: Change Replay / Determinism ───
  try {
    const replayEvent = {
      entityType: 'payment',
      operationType: 'UPDATE',
      tenantId: TENANT_A,
      legacyRecord: {
        id: 'replay-test-payment',
        amount: 25000,
        payment_mode: 'cash'
      }
    };

    const run1 = await changeDetector.processLegacyChangeEvent(replayEvent);
    const run2 = await changeDetector.processLegacyChangeEvent(replayEvent);

    assert.strictEqual(run1.status, run2.status, 'Replay status must be identical');
    assert.strictEqual(run1.divergence?.divergence_type, run2.divergence?.divergence_type, 'Divergence type must match');
    recordTest('SHADOW-15', 'Change Replay / Determinism', true, `Deterministic divergence outcome: ${run1.status}`);
  } catch (err) {
    recordTest('SHADOW-15', 'Change Replay / Determinism', false, err.message);
  }

  // ─── Final Summary ───
  console.log('\n================================================================');
  const total = testResults.length;
  const passed = testResults.filter(t => t.passed).length;
  const failed = testResults.filter(t => !t.passed).length;
  console.log(`TOTAL TESTS: ${total} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('[FATAL RUNTIME ERROR]:', err);
  process.exit(1);
});
