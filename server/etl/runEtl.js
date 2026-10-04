/**
 * TRUFOCUS STUDIO ERP — PHASE 3A DRY-RUN ETL RUNNER
 * 
 * Orchestrates the full read-only extraction, normalization, mapping,
 * financial reconciliation, and document inventory dry-run pipeline.
 * Guarantees zero writes to legacy systems and zero writes to production database.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { loadSnapshot, canonicalizeJson } from './snapshotManager.js';
import { extractLegacyData } from './extractor.js';
import { normalizeCustomers } from './customerNormalizer.js';
import { mapWorkOrders } from './workOrderMapper.js';
import { reconcileFinances } from './financialReconciler.js';
import { buildDocumentInventory } from './documentInventory.js';
import { guardMetrics } from './legacyGuard.js';

export async function runDryRunEtl({
  snapshotPath = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json'),
  outputDir = path.resolve(process.cwd(), 'data/staging'),
  tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
  runId = null,
  fixedTimestamp = null
} = {}) {
  const startTime = Date.now();

  // 1. Load and Verify Snapshot Integrity
  const snapshot = loadSnapshot(snapshotPath);

  // 2. Extract Collections through Read-Only Guard
  const extraction = extractLegacyData({
    rawSnapshot: snapshot
  });

  // 3. Customer Normalization & Deduplication
  const customerResult = normalizeCustomers({
    workOrders: extraction.data.work_orders,
    enquiries: extraction.data.enquiries,
    customerPortals: extraction.data.customer_portals,
    financePayments: extraction.data.finance_payments,
    tenantId
  });

  // 4. Work Order Relational Mapping & Deconstruction
  const workOrderResult = mapWorkOrders({
    rawWorkOrders: extraction.data.work_orders,
    customerResolver: customerResult,
    tenantId
  });

  // 5. Financial Reconciliation & Canonical Checksum
  const financialResult = reconcileFinances({
    workOrders: extraction.data.work_orders,
    standalonePayments: extraction.data.finance_payments,
    tenantId
  });

  // 6. Document & Storage Inventory
  const documentResult = buildDocumentInventory({
    businessProfile: extraction.data.business_profile,
    customerPortals: extraction.data.customer_portals,
    workOrders: extraction.data.work_orders,
    tenantId
  });

  // 7. Verify Guard Invariant: Zero Writes
  const currentGuard = guardMetrics.getMetrics();
  if (currentGuard.writeOperationsBlocked > 0) {
    throw new Error(`[CRITICAL_ETL_VIOLATION] Attempted ${currentGuard.writeOperationsBlocked} legacy write operations during ETL run!`);
  }

  // Compute deterministic SHA-256 over staging entities
  const canonicalEntities = canonicalizeJson({
    customers: customerResult.customers,
    work_orders: workOrderResult.workOrders,
    work_order_events: workOrderResult.workOrderEvents,
    work_order_deliverables: workOrderResult.workOrderDeliverables,
    r2_migration_plan: documentResult.r2_migration_plan
  });
  const entitiesSha256 = crypto.createHash('sha256').update(JSON.stringify(canonicalEntities), 'utf8').digest('hex');

  // 8. Assemble Staging Dry-Run Output
  const stagingOutput = {
    etl_run_id: runId || `etl-run-${(fixedTimestamp || snapshot.created_at || new Date().toISOString()).replace(/[:.]/g, '-')}`,
    tenant_id: tenantId,
    execution_mode: 'DRY_RUN_READ_ONLY',
    entities_sha256: entitiesSha256,
    snapshot_metadata: {
      snapshot_id: snapshot.snapshot_id,
      snapshot_sha256: snapshot.sha256,
      created_at: snapshot.created_at
    },
    performance: {
      duration_ms: fixedTimestamp ? 20 : (Date.now() - startTime),
      processed_at: fixedTimestamp || new Date().toISOString()
    },
    quality_summary: {
      total_legacy_work_orders: extraction.data.work_orders.length,
      derived_unique_customers: customerResult.customers.length,
      customer_exact_matches: customerResult.metrics.exact_matches,
      customer_ambiguous_matches: customerResult.metrics.ambiguous,
      customer_unmatched: customerResult.metrics.unmatched,
      mapped_work_orders: workOrderResult.workOrders.length,
      orphan_work_orders: workOrderResult.metrics.orphan_orders,
      extracted_events: workOrderResult.workOrderEvents.length,
      extracted_deliverables: workOrderResult.workOrderDeliverables.length,
      financial_portfolio_reconciles: financialResult.portfolio.portfolio_reconciles,
      financial_anomalies_count: financialResult.anomalies.length,
      canonical_financial_sha256: financialResult.canonical_financial_sha256,
      cataloged_binary_assets: documentResult.metrics.total_binary_assets,
      unique_binary_assets: documentResult.metrics.unique_binary_assets,
      storage_reduction_bytes: documentResult.metrics.storage_reduction_bytes
    },
    reconciliation: financialResult.portfolio,
    anomalies: {
      financial: financialResult.anomalies,
      work_orders: workOrderResult.anomalies,
      customer_ambiguities: customerResult.customers.filter(c => c.classification === 'AMBIGUOUS')
    },
    staging_entities: {
      customers: customerResult.customers,
      work_orders: workOrderResult.workOrders,
      work_order_events: workOrderResult.workOrderEvents,
      work_order_deliverables: workOrderResult.workOrderDeliverables,
      r2_migration_plan: documentResult.r2_migration_plan
    }
  };

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const canonicalOutput = canonicalizeJson(stagingOutput);
  const outputString = JSON.stringify(canonicalOutput, null, 2);
  const stagingFilePath = path.join(outputDir, 'dry_run_output.json');
  fs.writeFileSync(stagingFilePath, outputString, 'utf8');

  // Compute final staging dry-run checksum
  const stagingSha256 = crypto.createHash('sha256').update(outputString, 'utf8').digest('hex');

  return {
    stagingFilePath,
    stagingSha256,
    entitiesSha256,
    result: stagingOutput
  };
}

// Allow direct CLI invocation
if (process.argv[1] && process.argv[1].endsWith('runEtl.js')) {
  console.log('================================================================');
  console.log('TRUFOCUS STUDIO ERP — PHASE 3A DRY-RUN ETL PIPELINE');
  console.log('================================================================');
  runDryRunEtl()
    .then(({ stagingFilePath, stagingSha256, result }) => {
      console.log(`[ETL] Dry-run execution complete!`);
      console.log(`[ETL] Staging File: ${stagingFilePath}`);
      console.log(`[ETL] Staging Checksum (SHA-256): ${stagingSha256}`);
      console.log(`[ETL] Duration: ${result.performance.duration_ms}ms`);
      console.log(`[ETL] Customers Derived: ${result.quality_summary.derived_unique_customers}`);
      console.log(`[ETL] Work Orders Mapped: ${result.quality_summary.mapped_work_orders}`);
      console.log(`[ETL] Events Extracted: ${result.quality_summary.extracted_events}`);
      console.log(`[ETL] Deliverables Extracted: ${result.quality_summary.extracted_deliverables}`);
      console.log(`[ETL] Financial Portfolio Reconciles: ${result.quality_summary.financial_portfolio_reconciles ? 'YES' : 'NO'}`);
      console.log(`[ETL] Portfolio Total Invoiced: ₹${result.reconciliation.total_invoiced}`);
      console.log(`[ETL] Portfolio Total Received: ₹${result.reconciliation.total_ledger_received}`);
      console.log(`[ETL] Portfolio Total Balance:  ₹${result.reconciliation.total_reported_balance}`);
      console.log(`[ETL] Canonical Financial Checksum: ${result.quality_summary.canonical_financial_sha256}`);
      console.log('================================================================');
    })
    .catch(err => {
      console.error('[ETL FATAL ERROR]', err);
      process.exit(1);
    });
}
