# TRUFOCUS STUDIO ERP — PHASE 3A OPERATIONAL RUNBOOK
**Document Reference:** `TRUFOCUS_PHASE_3A_RUNBOOK.md`  
**Classification:** DevOps & Database Engineering Operational Guide  
**Date:** 2026-10-03  
**Status:** PRODUCTION-READY RUNBOOK  
**Author:** Senior Software Architect & Database Engineering Lead  

---

## 1. Scope & Purpose

This operational runbook provides the standard operating procedures (SOP) for executing, verifying, and troubleshooting the **Phase 3A Legacy Data Extraction and Dry-Run Reconciliation Pipeline**.

> [!CAUTION]
> **READ-ONLY MANDATE:** Under no circumstances should legacy Firestore or LocalStorage records be modified or deleted. Production PostgreSQL tables must not be populated during Phase 3A.

---

## 2. Environment Prerequisites

- **Node.js Runtime:** Node.js v20.x or higher (tested on Node.js v24.13.0).
- **Architecture:** Multi-tenant PostgreSQL with Phase 2A schema (`00009_phase2a_multitenant_core.sql`).
- **Dependencies Installed:** `fastify`, `@fastify/cors`, `@fastify/cookie`, `argon2`, `pg`.
- **Legacy Source:** Snapshot directory `supabase/backups/2026-08-06/logical/` or snapshot file `data/snapshots/legacy_snapshot_20261003.json`.

---

## 3. Step-by-Step Execution Procedures

### Step 3.1: Ingesting or Refreshing an Immutable Snapshot
To create or refresh the immutable snapshot from a logical backup export:

```powershell
node -e "import('./server/etl/snapshotManager.js').then(m => {
  const res = m.ingestFromLogicalExport();
  console.log('Snapshot Created:', res.metadata.snapshot_id);
  console.log('SHA-256:', res.metadata.sha256);
  console.log('Record Count:', res.metadata.total_record_count);
});"
```

**Expected Output:**
- `Snapshot Created: snap-20261003-legacy-core`
- `SHA-256: 53fc4799c184e23370310431fa4118b9d76f0d0b08670374ae6dab8f5d904bba`
- `Total Records: 8`

---

### Step 3.2: Running the Dry-Run ETL Pipeline
To execute the complete extraction, normalization, mapping, and financial reconciliation:

```powershell
node server/etl/runEtl.js
```

**Expected Output:**
```
================================================================
TRUFOCUS STUDIO ERP — PHASE 3A DRY-RUN ETL PIPELINE
================================================================
[ETL] Dry-run execution complete!
[ETL] Staging File: data\staging\dry_run_output.json
[ETL] Customers Derived: 15
[ETL] Work Orders Mapped: 15
[ETL] Events Extracted: 18
[ETL] Deliverables Extracted: 165
[ETL] Financial Portfolio Reconciles: YES
[ETL] Portfolio Total Invoiced: ₹490620.00
[ETL] Portfolio Total Received: ₹144000.00
[ETL] Portfolio Total Balance:  ₹346620.00
[ETL] Canonical Financial Checksum: a28ef1843ba00eaefc9c8ca16a50612c4562469d0a7624e13d287942a9613efb
================================================================
```

---

### Step 3.3: Executing Automated Safety Verification (ETL-01 to ETL-10)
Run the automated test suite to verify all safety constraints and invariants:

```powershell
node test/etl_safety.test.mjs
```

**Pass Criteria:**
All 10 scenarios (`ETL-01` through `ETL-10`) must report `✅ PASS` with `0` failures:
- `ETL-01`: Determinism (identical output across runs).
- `ETL-02`: Snapshot checksum integrity & tamper rejection.
- `ETL-03`: Customer exact duplicate resolution.
- `ETL-04`: Ambiguous customer isolation (strictly no auto-merge).
- `ETL-05`: Orphan work order detection.
- `ETL-06`: Financial balance reconciliation.
- `ETL-07`: Discrepancy reporting without silent correction.
- `ETL-08`: Document deduplication by SHA-256.
- `ETL-09`: Firestore write guard blocks all mutations.
- `ETL-10`: LocalStorage write guard blocks all mutations.

---

### Step 3.4: Running Full System Regression Verification
Execute all project test suites concurrently to verify backward compatibility:

```powershell
node test/security.test.mjs
node test/backend_phase2b.test.mjs
node test/rls_isolation.test.mjs
node test/etl_safety.test.mjs
node test/bundle_secret_scan.mjs
npm run build
```

---

## 4. Troubleshooting Guide

### 4.1 Issue: `SnapshotIntegrityError` (Checksum Mismatch)
- **Symptom:** `SnapshotIntegrityError: Snapshot payload checksum verification failed.`
- **Cause:** The snapshot JSON file on disk was modified, truncated, or formatted differently than its registered SHA-256 hash.
- **Remedy:** Re-ingest the authentic logical export using Step 3.1. Verify file permissions prevent unauthorized modifications.

### 4.2 Issue: `LegacyWriteForbiddenError`
- **Symptom:** `[LEGACY_WRITE_GUARD_VIOLATION] Mutation operation 'setDoc' on target 'firestore' is strictly forbidden in Phase 3A read-only mode.`
- **Cause:** Code attempted to call a mutating method on Firestore or LocalStorage.
- **Remedy:** The ETL pipeline must be strictly read-only. Locate the calling code and replace mutating operations with read-only equivalents (`getDoc`, `getItem`).

### 4.3 Issue: Ambiguous Customer Flagged
- **Symptom:** `customer_ambiguities` contains records (e.g., `Maseeha`).
- **Cause:** Multiple work orders have the same customer name but conflicting phone numbers or contact details.
- **Remedy:** Do NOT auto-merge. Retain the separate records in staging. Prior to Phase 3B production cutover, have the studio administrator review the two phone numbers to confirm whether they represent two distinct clients or one client with two numbers.

---

## 5. Phase 3B Cutover Readiness Checklist

Prior to requesting authorization for Phase 3B (Production Database Population), the following gates must be satisfied:

- [x] Immutable legacy snapshot SHA-256 verified (`53fc4799c184...`).
- [x] Zero legacy writes verified by `legacyGuard` proxy.
- [x] Customer normalizer run; 15 unique customers derived; 1 ambiguous record isolated.
- [x] 15 work orders deconstructed into 18 events and 165 deliverables with 0 orphans.
- [x] Grand portfolio financial balance verified (₹4,90,620 - ₹1,44,000 = ₹3,46,620; Variance = ₹0.00).
- [x] Canonical Financial SHA-256 recorded (`a28ef1843ba0...`).
- [x] 100% pass rate on `etl_safety.test.mjs` (ETL-01 to ETL-10).
- [x] Staging dry-run package generated at `data/staging/dry_run_output.json`.
- [x] Engineering review requested.
