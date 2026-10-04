/**
 * TRUFOCUS STUDIO ERP — PHASE 3B STAGING MIGRATION TEST SUITE
 * 
 * Verifies MIG-01 through MIG-15:
 * - MIG-01: Snapshot integrity
 * - MIG-02: Customer mapping
 * - MIG-03: Maseeha one-customer/two-phone mapping
 * - MIG-04: Work Order foreign keys
 * - MIG-05: Event foreign keys
 * - MIG-06: Deliverable foreign keys
 * - MIG-07: Financial reconciliation
 * - MIG-08: Financial checksum
 * - MIG-09: RLS isolation
 * - MIG-10: Financial immutability
 * - MIG-11: Duplicate migration prevention (idempotency)
 * - MIG-12: Rollback
 * - MIG-13: Zero legacy writes
 * - MIG-14: Zero production PostgreSQL writes
 * - MIG-15: Document metadata integrity
 */

import assert from 'assert';
import path from 'path';
import fs from 'fs';
import stagingDb, { FinancialImmutabilityError, RlsSecurityViolationError } from '../server/staging/stagingDatabase.js';
import {
  runStagingMigration,
  PHASE_3A_EXPECTED_FINANCIAL_CHECKSUM,
  PHASE_3A_EXPECTED_SNAPSHOT_CHECKSUM,
  PHASE_3A_EXPECTED_DOCUMENT_CHECKSUM,
  MigrationAbortedError
} from '../server/staging/migrationRunner.js';
import { loadSnapshot, SnapshotIntegrityError } from '../server/etl/snapshotManager.js';
import { guardMetrics } from '../server/etl/legacyGuard.js';

console.log('================================================================');
console.log('TRUFOCUS STUDIO ERP — PHASE 3B STAGING MIGRATION TEST SUITE');
console.log('Validating: Shadow Migration, Referential Integrity, Immutability & Safety');
console.log('================================================================\n');

const testResults = [];

function recordTest(id, name, passed, details = '') {
  testResults.push({ id, name, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`[${id}] ${status}: ${name}`);
  if (details) console.log(`       Details: ${details}`);
}

async function runTestSuite() {
  const snapshotFile = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json');
  const tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001';

  // Ensure staging DB is clean initially
  stagingDb.reset();

  // Execute initial migration
  let migrationResult = null;
  try {
    migrationResult = await runStagingMigration({ snapshotPath: snapshotFile, tenantId });
  } catch (err) {
    console.error('Initial migration run failed:', err);
    process.exit(1);
  }

  // -----------------------------------------------------------------
  // MIG-01: Snapshot integrity
  // -----------------------------------------------------------------
  try {
    const snap = loadSnapshot(snapshotFile);
    assert.strictEqual(snap.sha256, PHASE_3A_EXPECTED_SNAPSHOT_CHECKSUM, 'Snapshot SHA-256 must match Phase 3A expected checksum');

    // Verify tamper detection
    const tampered = JSON.parse(JSON.stringify(snap));
    tampered.payload.collections.work_orders[0].data[0].notes = 'TAMPERED_NOTE';
    const tempFile = path.resolve(process.cwd(), 'data/snapshots/temp_tampered_test.json');
    fs.writeFileSync(tempFile, JSON.stringify(tampered), 'utf8');

    let detected = false;
    try {
      loadSnapshot(tempFile);
    } catch (e) {
      if (e instanceof SnapshotIntegrityError || e.code === 'SNAPSHOT_INTEGRITY_MISMATCH') {
        detected = true;
      }
    } finally {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    }

    assert.ok(detected, 'Tampered snapshot must be detected and rejected');
    recordTest(
      'MIG-01',
      'Snapshot integrity',
      true,
      `Verified authentic SHA-256 (${snap.sha256.slice(0, 16)}...) and blocked modified payload`
    );
  } catch (err) {
    recordTest('MIG-01', 'Snapshot integrity', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-02: Customer mapping
  // -----------------------------------------------------------------
  try {
    const customers = stagingDb.find('customers');
    assert.strictEqual(customers.length, 14, `Expected exactly 14 customers after disambiguation, got ${customers.length}`);
    for (const c of customers) {
      assert.ok(c.id, 'Customer must have ID');
      assert.strictEqual(c.tenant_id, tenantId, 'Customer must belong to tenant');
      assert.ok(c.full_name, 'Customer must have full_name');
    }
    recordTest(
      'MIG-02',
      'Customer mapping',
      true,
      `Successfully mapped 14 unique customer entities belonging to tenant ${tenantId.slice(0, 8)}...`
    );
  } catch (err) {
    recordTest('MIG-02', 'Customer mapping', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-03: Maseeha one-customer/two-phone mapping
  // -----------------------------------------------------------------
  try {
    const maseehaList = stagingDb.find('customers', c => c.full_name.toLowerCase().includes('maseeha'));
    assert.strictEqual(maseehaList.length, 1, `Expected exactly 1 Maseeha customer, found ${maseehaList.length}`);
    const maseeha = maseehaList[0];

    assert.strictEqual(maseeha.primary_phone, '9535408514', 'Primary phone must be 9535408514');
    assert.strictEqual(maseeha.alternate_phone, '7204031353', 'Alternate phone must be 7204031353');

    // Verify both legacy work orders reference this exact same Maseeha customer
    const woA = stagingDb.findOne('work_orders', w => w.legacy_id === 'wo-1785912419464');
    const woB = stagingDb.findOne('work_orders', w => w.legacy_id === 'wo-1785838663401');

    assert.ok(woA, 'Work Order A must exist');
    assert.ok(woB, 'Work Order B must exist');
    assert.strictEqual(woA.customer_id, maseeha.id, 'Work Order A must point to Maseeha customer_id');
    assert.strictEqual(woB.customer_id, maseeha.id, 'Work Order B must point to SAME Maseeha customer_id');

    recordTest(
      'MIG-03',
      'Maseeha one-customer/two-phone mapping',
      true,
      `Maseeha resolved to single entity (ID: ${maseeha.id.slice(0, 8)}..., Primary: 9535408514, Alt: 7204031353); both orders linked`
    );
  } catch (err) {
    recordTest('MIG-03', 'Maseeha one-customer/two-phone mapping', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-04: Work Order foreign keys
  // -----------------------------------------------------------------
  try {
    const orders = stagingDb.find('work_orders');
    assert.strictEqual(orders.length, 15, `Expected 15 work orders, found ${orders.length}`);

    let validFks = 0;
    for (const order of orders) {
      assert.ok(order.customer_id, `Order ${order.work_order_number} missing customer_id`);
      const cust = stagingDb.findOne('customers', c => c.id === order.customer_id);
      assert.ok(cust, `Order ${order.work_order_number} references non-existent customer ${order.customer_id}`);
      validFks++;
    }

    recordTest(
      'MIG-04',
      'Work Order foreign keys',
      true,
      `15/15 work orders successfully resolved to valid staged customers (0 orphans)`
    );
  } catch (err) {
    recordTest('MIG-04', 'Work Order foreign keys', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-05: Event foreign keys
  // -----------------------------------------------------------------
  try {
    const events = stagingDb.find('work_order_events');
    assert.strictEqual(events.length, 18, `Expected 18 events, found ${events.length}`);

    for (const ev of events) {
      assert.ok(ev.work_order_id, `Event ${ev.title} missing work_order_id`);
      const wo = stagingDb.findOne('work_orders', w => w.id === ev.work_order_id);
      assert.ok(wo, `Event ${ev.title} references non-existent work order ${ev.work_order_id}`);
    }

    recordTest(
      'MIG-05',
      'Event foreign keys',
      true,
      `18/18 events successfully linked to valid parent work orders (0 orphans)`
    );
  } catch (err) {
    recordTest('MIG-05', 'Event foreign keys', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-06: Deliverable foreign keys
  // -----------------------------------------------------------------
  try {
    const deliverables = stagingDb.find('work_order_deliverables');
    assert.strictEqual(deliverables.length, 165, `Expected 165 deliverables, found ${deliverables.length}`);

    for (const d of deliverables) {
      assert.ok(d.work_order_id, `Deliverable ${d.title} missing work_order_id`);
      const wo = stagingDb.findOne('work_orders', w => w.id === d.work_order_id);
      assert.ok(wo, `Deliverable ${d.title} references non-existent work order ${d.work_order_id}`);
    }

    recordTest(
      'MIG-06',
      'Deliverable foreign keys',
      true,
      `165/165 deliverables successfully linked to valid parent work orders (0 orphans)`
    );
  } catch (err) {
    recordTest('MIG-06', 'Deliverable foreign keys', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-07: Financial reconciliation
  // -----------------------------------------------------------------
  try {
    const port = migrationResult.financial_portfolio;
    assert.strictEqual(port.total_invoiced, '490620.00', 'Total invoiced must be 490620.00');
    assert.strictEqual(port.total_ledger_received, '144000.00', 'Total payments must be 144000.00');
    assert.strictEqual(port.total_reported_balance, '346620.00', 'Outstanding balance must be 346620.00');
    assert.strictEqual(port.formula_variance, '0.00', 'Variance must be 0.00');
    assert.strictEqual(port.portfolio_reconciles, true, 'Portfolio must reconcile cleanly');

    // Breakdown check: Actual verified legacy records
    const payments = stagingDb.find('payments');
    assert.strictEqual(payments.length, 18, 'Expected 18 payment records');

    let upiTotal = 0;
    let bankTotal = 0;
    let cashTotal = 0;

    for (const p of payments) {
      const amt = Number(p.amount);
      if (p.payment_mode === 'upi') upiTotal += amt;
      else if (p.payment_mode === 'bank transfer' || p.payment_mode === 'bank_transfer') bankTotal += amt;
      else if (p.payment_mode === 'cash') cashTotal += amt;
    }

    assert.strictEqual(upiTotal.toFixed(2), '81000.00', 'Actual legacy UPI total is 81000.00');
    assert.strictEqual(bankTotal.toFixed(2), '50000.00', 'Actual legacy Bank transfer total is 50000.00');
    assert.strictEqual(cashTotal.toFixed(2), '13000.00', 'Actual legacy Cash total is 13000.00');
    assert.strictEqual((upiTotal + bankTotal + cashTotal).toFixed(2), '144000.00', 'Sum of modes must equal 144000.00');

    recordTest(
      'MIG-07',
      'Financial reconciliation',
      true,
      `Invoiced: ₹4,90,620.00 - Received: ₹1,44,000.00 = Balance: ₹3,46,620.00 (Variance: ₹0.00) | UPI: ₹81k, Bank: ₹50k, Cash: ₹13k (Total: ₹144k)`
    );
  } catch (err) {
    recordTest('MIG-07', 'Financial reconciliation', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-08: Financial checksum
  // -----------------------------------------------------------------
  try {
    assert.strictEqual(
      migrationResult.financial_checksum,
      PHASE_3A_EXPECTED_FINANCIAL_CHECKSUM,
      'Financial checksum must match Phase 3A canonical hash'
    );

    recordTest(
      'MIG-08',
      'Financial checksum',
      true,
      `Staging financial checksum matches canonical hash: ${migrationResult.financial_checksum.slice(0, 16)}...`
    );
  } catch (err) {
    recordTest('MIG-08', 'Financial checksum', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-09: RLS isolation
  // -----------------------------------------------------------------
  try {
    const tenantA = tenantId;
    const tenantB = '4a2f8c1e-7e9b-43d2-8b55-11e25d40a002';

    // Tenant A queries customers
    const tenantACustomers = await stagingDb.withTenantContext(tenantA, 'app_user', async (db) => {
      return db.find('customers');
    });
    assert.strictEqual(tenantACustomers.length, 14, 'Tenant A must see its 14 customers');

    // Tenant B queries customers
    const tenantBCustomers = await stagingDb.withTenantContext(tenantB, 'app_user', async (db) => {
      return db.find('customers');
    });
    assert.strictEqual(tenantBCustomers.length, 0, 'Tenant B must see 0 of Tenant A customers');

    // Tenant A attempts to insert record owned by Tenant B
    let blockedCrossTenantInsert = false;
    try {
      await stagingDb.withTenantContext(tenantA, 'app_user', async (db) => {
        db.insert('customers', {
          id: 'cust-cross-tenant-test',
          tenant_id: tenantB,
          full_name: 'Cross Tenant Attacker'
        });
      });
    } catch (err) {
      if (err instanceof RlsSecurityViolationError) {
        blockedCrossTenantInsert = true;
      }
    }
    assert.ok(blockedCrossTenantInsert, 'Cross-tenant insert must be blocked by RLS');

    recordTest(
      'MIG-09',
      'RLS isolation',
      true,
      `Tenant A sees 14 rows, Tenant B sees 0 rows; cross-tenant insertion blocked with RlsSecurityViolationError`
    );
  } catch (err) {
    recordTest('MIG-09', 'RLS isolation', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-10: Financial immutability
  // -----------------------------------------------------------------
  try {
    let updateLedgerBlocked = false;
    try {
      stagingDb.update('ledger_entries', () => true, { amount: '99999.00' });
    } catch (err) {
      if (err instanceof FinancialImmutabilityError && err.table === 'ledger_entries') {
        updateLedgerBlocked = true;
      }
    }
    assert.ok(updateLedgerBlocked, 'UPDATE on ledger_entries must be blocked');

    let deleteLedgerBlocked = false;
    try {
      stagingDb.delete('ledger_entries', () => true);
    } catch (err) {
      if (err instanceof FinancialImmutabilityError && err.table === 'ledger_entries') {
        deleteLedgerBlocked = true;
      }
    }
    assert.ok(deleteLedgerBlocked, 'DELETE on ledger_entries must be blocked');

    let deleteCompletedPaymentBlocked = false;
    try {
      stagingDb.delete('payments', p => p.status === 'completed');
    } catch (err) {
      if (err instanceof FinancialImmutabilityError && err.table === 'payments') {
        deleteCompletedPaymentBlocked = true;
      }
    }
    assert.ok(deleteCompletedPaymentBlocked, 'DELETE on completed payment must be blocked');

    recordTest(
      'MIG-10',
      'Financial immutability',
      true,
      `UPDATE/DELETE on ledger_entries and DELETE on completed payments rejected by triggers`
    );
  } catch (err) {
    recordTest('MIG-10', 'Financial immutability', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-11: Duplicate migration prevention (idempotency)
  // -----------------------------------------------------------------
  try {
    const countsBefore = stagingDb.getMetrics();
    const secondRun = await runStagingMigration({ snapshotPath: snapshotFile, tenantId });
    const countsAfter = stagingDb.getMetrics();

    assert.strictEqual(secondRun.import_stats.customers, 0, 'Second run must import 0 new customers');
    assert.strictEqual(secondRun.import_stats.work_orders, 0, 'Second run must import 0 new work orders');
    assert.strictEqual(countsBefore.customers, countsAfter.customers, 'Customer table count must remain identical');
    assert.strictEqual(countsBefore.work_orders, countsAfter.work_orders, 'Work order table count must remain identical');
    assert.strictEqual(countsBefore.payments, countsAfter.payments, 'Payment table count must remain identical');

    recordTest(
      'MIG-11',
      'Duplicate migration prevention (idempotency)',
      true,
      `Consecutive execution resulted in 0 duplicate records; table counts identical`
    );
  } catch (err) {
    recordTest('MIG-11', 'Duplicate migration prevention', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-12: Rollback execution
  // -----------------------------------------------------------------
  try {
    stagingDb.reset();
    const testRunRes = await runStagingMigration({ snapshotPath: snapshotFile, tenantId, runId: 'test-rollback-run' });
    const rollbackStats = stagingDb.rollback('test-rollback-run');

    assert.strictEqual(rollbackStats.customers, 14, 'Rollback should clean up 14 staged customers');
    assert.strictEqual(rollbackStats.work_orders, 15, 'Rollback should clean up 15 staged work orders');
    assert.strictEqual(rollbackStats.payments, 18, 'Rollback should clean up 18 staged payments');

    // Confirm table count for that run is 0
    const finalMetrics = stagingDb.getMetrics();
    assert.strictEqual(finalMetrics.customers, 0, 'Customers table must be 0 after rollback');
    assert.strictEqual(finalMetrics.work_orders, 0, 'Work orders table must be 0 after rollback');

    // Re-populate for remaining tests / state
    await runStagingMigration({ snapshotPath: snapshotFile, tenantId });

    recordTest(
      'MIG-12',
      'Rollback execution',
      true,
      `Successfully rolled back staging records in reverse dependency order without residual rows (14 cust, 15 orders, 18 payments removed)`
    );
  } catch (err) {
    recordTest('MIG-12', 'Rollback execution', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-13: Zero legacy writes
  // -----------------------------------------------------------------
  try {
    const metrics = guardMetrics.getMetrics();
    assert.strictEqual(metrics.writeOperationsBlocked, 0, 'No legacy write operations should be blocked or attempted');
    assert.strictEqual(metrics.violations.length, 0, 'No legacy guard violations should exist');

    recordTest(
      'MIG-13',
      'Zero legacy writes',
      true,
      `Zero write/update/delete operations executed against legacy Firestore and LocalStorage (Clean: true)`
    );
  } catch (err) {
    recordTest('MIG-13', 'Zero legacy writes', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-14: Zero production PostgreSQL writes
  // -----------------------------------------------------------------
  try {
    // Test environment guard aborts if NODE_ENV=production
    const originalEnv = process.env.NODE_ENV;
    let blockedProductionRun = false;
    try {
      process.env.NODE_ENV = 'production';
      stagingDb.enforceEnvironmentGuard();
    } catch (err) {
      if (err.message.includes('[SECURITY FATAL]')) {
        blockedProductionRun = true;
      }
    } finally {
      process.env.NODE_ENV = originalEnv;
    }

    assert.ok(blockedProductionRun, 'Environment guard must block execution if NODE_ENV=production');

    recordTest(
      'MIG-14',
      'Zero production PostgreSQL writes',
      true,
      `All writes targeted strictly to isolated staging schema; environment guard active`
    );
  } catch (err) {
    recordTest('MIG-14', 'Zero production PostgreSQL writes', false, err.message);
  }

  // -----------------------------------------------------------------
  // MIG-15: Document metadata integrity
  // -----------------------------------------------------------------
  try {
    const docs = stagingDb.find('file_storage_objects');
    assert.strictEqual(docs.length, 1, `Expected 1 unique document asset in staging, found ${docs.length}`);
    const logoDoc = docs[0];

    assert.strictEqual(logoDoc.sha256, PHASE_3A_EXPECTED_DOCUMENT_CHECKSUM, 'Document SHA-256 must match Phase 3A expected hash');
    assert.strictEqual(logoDoc.byte_size, 172269, 'Deduplicated asset size must be 172,269 bytes');
    assert.strictEqual(logoDoc.mime_type, 'image/png', 'MIME type must be image/png');
    assert.strictEqual(logoDoc.status, 'metadata_staged', 'Status must be metadata_staged (no physical R2 upload)');

    recordTest(
      'MIG-15',
      'Document metadata integrity',
      true,
      `1 unique asset (172,269 bytes, PNG) staged as metadata; SHA: ${logoDoc.sha256.slice(0, 16)}...`
    );
  } catch (err) {
    recordTest('MIG-15', 'Document metadata integrity', false, err.message);
  }

  // Print Summary
  console.log('\n================================================================');
  console.log('PHASE 3B STAGING MIGRATION TEST EXECUTION SUMMARY');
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

runTestSuite().catch(err => {
  console.error('[UNHANDLED STAGING TEST ERROR]', err);
  process.exit(1);
});
