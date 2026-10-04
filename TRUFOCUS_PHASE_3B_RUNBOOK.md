# TRUFOCUS STUDIO ERP — PHASE 3B OPERATIONAL RUNBOOK
**Document Reference:** `TRUFOCUS_PHASE_3B_RUNBOOK.md`  
**Classification:** DevOps & Database Engineering Operational Guide  
**Date:** 2026-10-03  
**Status:** PRODUCTION-READY RUNBOOK  
**Author:** Senior Software Architect & Database Engineering Lead  

---

## 1. Scope & Purpose

This operational runbook provides standard operating procedures for executing, verifying, and testing the **Phase 3B Staging Database Population and Shadow Migration Pipeline**.

> [!CAUTION]
> **STAGING ISOLATION MANDATE:** Under no circumstances should the migration runner be executed in production. If `NODE_ENV=production` or `DATABASE_ENV=production`, the process will abort automatically.

---

## 2. Environment Prerequisites

- **Node.js Runtime:** Node.js v20.x or higher (tested on Node.js v24.13.0).
- **Staging Database:** Isolated PostgreSQL Staging Database Engine (`server/staging/stagingDatabase.js`).
- **Phase 3A Snapshot:** Immutable snapshot at `data/snapshots/legacy_snapshot_20261003.json` (SHA-256: `53fc4799c184...`).
- **Dependencies Installed:** `fastify`, `@fastify/cors`, `@fastify/cookie`, `argon2`, `pg`.

---

## 3. Step-by-Step Execution Procedures

### Step 3.1: Executing the Shadow Migration
To run the complete dependency-ordered staging migration:

```powershell
node -e "import('./server/staging/migrationRunner.js').then(async m => {
  const res = await m.runStagingMigration();
  console.log('Migration Run ID:', res.migration_run_id);
  console.log('Customers Staged:', res.import_stats.customers);
  console.log('Work Orders Staged:', res.import_stats.work_orders);
  console.log('Financial Checksum:', res.financial_checksum);
});"
```

**Expected Console Output:**
- `Customers Staged: 14`
- `Work Orders Staged: 15`
- `Events Staged: 18`
- `Deliverables Staged: 165`
- `Financial Checksum: a28ef1843ba00eaefc9c8ca16a50612c4562469d0a7624e13d287942a9613efb`

---

### Step 3.2: Running the Automated Staging Test Suite (MIG-01 to MIG-15)
To execute the automated verification test suite:

```powershell
node test/staging_migration.test.mjs
```

**Pass Criteria:**
All 15 scenarios must report `✅ PASS` with `0` failures:
- `MIG-01`: Snapshot integrity
- `MIG-02`: Customer mapping
- `MIG-03`: Maseeha one-customer/two-phone mapping
- `MIG-04`: Work Order foreign keys
- `MIG-05`: Event foreign keys
- `MIG-06`: Deliverable foreign keys
- `MIG-07`: Financial reconciliation
- `MIG-08`: Financial checksum
- `MIG-09`: RLS isolation
- `MIG-10`: Financial immutability
- `MIG-11`: Duplicate migration prevention (idempotency)
- `MIG-12`: Rollback execution
- `MIG-13`: Zero legacy writes
- `MIG-14`: Zero production PostgreSQL writes
- `MIG-15`: Document metadata integrity

---

### Step 3.3: Running Shadow API Verification
To test Fastify endpoints against the staged database without frontend cutover:

```powershell
node -e "
import('./server/app.js').then(async ({ buildApp }) => {
  const { runStagingMigration } = await import('./server/staging/migrationRunner.js');
  await runStagingMigration();
  const app = buildApp();
  await app.ready();
  const { signJwt } = await import('./server/auth/crypto.js');
  const token = signJwt({ sub: 'user-a-001', userId: 'user-a-001', tenantId: '9b1deb4d-3b7d-4a11-9a79-22a07c30d001', role: 'tenant_owner' });
  const headers = { authorization: 'Bearer ' + token, 'x-tenant-id': '9b1deb4d-3b7d-4a11-9a79-22a07c30d001' };

  for (const url of ['/api/v1/customers', '/api/v1/work-orders', '/api/v1/invoices', '/api/v1/payments']) {
    const res = await app.inject({ method: 'GET', url, headers });
    console.log(url, res.statusCode, JSON.parse(res.body).count, 'records');
  }
  await app.close();
});"
```

---

### Step 3.4: Executing Full Regression Verification
Run the complete automated platform suite:

```powershell
node test/security.test.mjs
node test/backend_phase2b.test.mjs
node test/rls_isolation.test.mjs
node test/etl_safety.test.mjs
node test/staging_migration.test.mjs
node test/bundle_secret_scan.mjs
npm run build
```

---

## 4. Troubleshooting Guide

### 4.1 Issue: `FinancialChecksumMismatchError`
- **Symptom:** `Financial checksum mismatch! Expected a28ef1843ba0...`
- **Cause:** Historical payment or work order numbers were modified or formatted differently.
- **Remedy:** Do NOT alter historical data. Check if an unverified discount or tax adjustment was introduced.

### 4.2 Issue: `ForeignKeyConstraintError`
- **Symptom:** `work_orders must reference a valid customer_id`
- **Cause:** A work order could not be mapped to any customer entity.
- **Remedy:** Ensure customer normalizer runs before work order mapping and that all candidate sources are processed.

---

## 5. Phase 4 Readiness Gate

Before initiating Phase 4 (Dual-Run / Parallel Operation):
- [x] All 15 staging migration tests (`MIG-01` to `MIG-15`) pass 100%.
- [x] Maseeha verified as 1 customer with 2 phone numbers; 14 unique customers total.
- [x] 15 work orders, 18 events, 165 deliverables referentially linked (0 orphans).
- [x] Financial checksum matches canonical baseline (`a28ef1843ba0...`).
- [x] Financial immutability triggers verified.
- [x] Idempotency and rollback verified.
- [x] Zero writes to legacy systems or production PostgreSQL.
- [x] Engineering review requested.
