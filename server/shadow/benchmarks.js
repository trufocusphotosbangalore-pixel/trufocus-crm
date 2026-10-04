/**
 * TRUFOCUS STUDIO ERP — PHASE 4 BENCHMARK SUITE
 * Module: server/shadow/benchmarks.js
 * 
 * Measures operational performance of the shadow staging ERP:
 * 1. API endpoint response times (/customers, /work-orders, /invoices, /payments)
 * 2. Database query latency under RLS context
 * 3. Change detection ingestion and divergence comparison latency
 * 4. Reconciliation engine execution duration
 */

import { performance } from 'perf_hooks';
import buildApp from '../app.js';
import stagingDb from '../staging/stagingDatabase.js';
import changeDetector from './changeDetector.js';
import reconciler from './reconciler.js';
import userRepo from '../db/userRepository.js';
import { signJwt } from '../auth/crypto.js';
import { ROLES } from '../auth/permissions.js';
import path from 'path';
import { runStagingMigration } from '../staging/migrationRunner.js';

export async function runShadowBenchmarks({ tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001', iterations = 10 } = {}) {
  // Ensure staging database has migrated records
  if (stagingDb.tables.customers.length === 0) {
    const snapshotPath = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json');
    await runStagingMigration({ snapshotPath, tenantId });
  }

  const benchmarkResults = {
    timestamp: new Date().toISOString(),
    tenantId,
    api_endpoints: {},
    database_queries: {},
    change_detection: {},
    reconciliation: {}
  };

  // Setup benchmark user and membership in userRepo if not existing
  let benchUser = await userRepo.findById('bench-user-001');
  if (!benchUser) {
    benchUser = await userRepo.createUser({
      id: 'bench-user-001',
      email: 'benchmark@trufocus.photos',
      fullName: 'Benchmark Suite Runner'
    });
    userRepo.organizations.set(tenantId, {
      id: tenantId,
      slug: 'trufocus-blr',
      name: 'Trufocus Bangalore',
      status: 'active'
    });
    await userRepo.addMembership({
      userId: 'bench-user-001',
      tenantId,
      role: ROLES.TENANT_OWNER
    });
  }

  const token = signJwt({
    userId: 'bench-user-001',
    email: 'benchmark@trufocus.photos',
    role: ROLES.TENANT_OWNER,
    tenantId
  });

  // 1. Initialize Fastify app for in-process HTTP benchmarking
  const app = buildApp();
  await app.ready();

  const endpoints = [
    { name: 'GET /health', method: 'GET', url: '/health', useAuth: false },
    { name: 'GET /api/v1/customers', method: 'GET', url: '/api/v1/customers', useAuth: true },
    { name: 'GET /api/v1/work-orders', method: 'GET', url: '/api/v1/work-orders', useAuth: true },
    { name: 'GET /api/v1/invoices', method: 'GET', url: '/api/v1/invoices', useAuth: true },
    { name: 'GET /api/v1/payments', method: 'GET', url: '/api/v1/payments', useAuth: true }
  ];

  for (const ep of endpoints) {
    const latencies = [];
    const headers = { 'x-tenant-id': tenantId };
    if (ep.useAuth) {
      headers.authorization = `Bearer ${token}`;
    }

    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      const res = await app.inject({
        method: ep.method,
        url: ep.url,
        headers
      });
      const t1 = performance.now();
      latencies.push(t1 - t0);
    }
    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const min = Math.min(...latencies);
    const max = Math.max(...latencies);
    const p95 = latencies.sort((a, b) => a - b)[Math.floor(latencies.length * 0.95)] || max;

    benchmarkResults.api_endpoints[ep.name] = {
      avg_ms: parseFloat(avg.toFixed(2)),
      min_ms: parseFloat(min.toFixed(2)),
      max_ms: parseFloat(max.toFixed(2)),
      p95_ms: parseFloat(p95.toFixed(2)),
      iterations
    };
  }

  await app.close();

  // 2. Database Query Latency under RLS
  const dbQueries = [
    {
      name: 'RLS Filter: Customers Query',
      action: async () => {
        return await stagingDb.withTenantContext(tenantId, 'app_user', async () => {
          return stagingDb.find('customers', c => c.tenant_id === tenantId);
        });
      }
    },
    {
      name: 'RLS Filter: Work Orders Join Events Query',
      action: async () => {
        return await stagingDb.withTenantContext(tenantId, 'app_user', async () => {
          const orders = stagingDb.find('work_orders', w => w.tenant_id === tenantId);
          return orders.map(o => ({
            ...o,
            events: stagingDb.find('work_order_events', e => e.work_order_id === o.id)
          }));
        });
      }
    },
    {
      name: 'RLS Filter: Financial Ledger Aggregate',
      action: async () => {
        return await stagingDb.withTenantContext(tenantId, 'app_user', async () => {
          const entries = stagingDb.find('ledger_entries', l => l.tenant_id === tenantId);
          return entries.reduce((s, e) => s + parseFloat(e.amount || 0), 0);
        });
      }
    }
  ];

  for (const q of dbQueries) {
    const latencies = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      await q.action();
      const t1 = performance.now();
      latencies.push(t1 - t0);
    }
    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const min = Math.min(...latencies);
    const max = Math.max(...latencies);

    benchmarkResults.database_queries[q.name] = {
      avg_ms: parseFloat(avg.toFixed(3)),
      min_ms: parseFloat(min.toFixed(3)),
      max_ms: parseFloat(max.toFixed(3)),
      iterations
    };
  }

  // 3. Change Detection Latency
  const sampleChange = {
    entityType: 'work_order',
    operationType: 'UPDATE',
    tenantId,
    legacyRecord: {
      id: 'legacy-wo-bench',
      work_order_number: 'TF-2026-0001',
      status: 'confirmed',
      payment: {
        net_amount: 50000,
        amount_received: 20000,
        balance_amount: 30000
      }
    }
  };

  const changeLatencies = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await changeDetector.processLegacyChangeEvent(sampleChange);
    const t1 = performance.now();
    changeLatencies.push(t1 - t0);
  }
  const avgChange = changeLatencies.reduce((a, b) => a + b, 0) / changeLatencies.length;
  benchmarkResults.change_detection['processLegacyChangeEvent'] = {
    avg_ms: parseFloat(avgChange.toFixed(3)),
    min_ms: parseFloat(Math.min(...changeLatencies).toFixed(3)),
    max_ms: parseFloat(Math.max(...changeLatencies).toFixed(3)),
    iterations
  };

  // 4. Reconciliation Engine Latency
  const tRec0 = performance.now();
  const recRes = await reconciler.runDailyReconciliation({ tenantId, dateStr: 'benchmarks' });
  const tRec1 = performance.now();
  benchmarkResults.reconciliation = {
    duration_ms: parseFloat((tRec1 - tRec0).toFixed(2)),
    overall_status: recRes.report.overall_status,
    total_checks: recRes.report.summary.total_checks
  };

  return benchmarkResults;
}

export default runShadowBenchmarks;
