# TRUFOCUS STUDIO ERP — PHASE 3A DATA QUALITY REPORT
**Document Reference:** `TRUFOCUS_PHASE_3A_DATA_QUALITY_REPORT.md`  
**Classification:** Internal Confidential / Master Engineering Directive  
**Date:** 2026-10-03  
**Status:** COMPLETE (DRY-RUN READ-ONLY AUDIT)  
**Author:** Senior Software Architect & Database Engineering Lead  

---

## 1. Executive Summary

This Data Quality Report documents the comprehensive, read-only extraction and structural quality assessment of all legacy data residing in the Trufocus CRM system (Firestore backups, logical exports, and browser LocalStorage schemas).

In strict compliance with the **Phase 3A Engineering Directive**, zero write, update, or delete operations were executed against legacy systems. All extraction operations were mediated through the read-only `legacyGuard` proxy. The objective of this phase is to establish absolute empirical certainty regarding the quality, hygiene, entity relationships, anomalies, and structural integrity of legacy data prior to any production migration in Phase 3B.

### Key Quality Metrics Summary

| Metric Dimension | Extracted Count | Validated / Reconciled | Anomalies / Flags | Quality Rating |
| :--- | :--- | :--- | :--- | :--- |
| **Legacy Snapshot Size** | 1,038,661 bytes (1.04 MB) | 1,038,661 bytes | 0 byte corruptions | **100.0% Verified** |
| **Snapshot Checksum** | SHA-256 Verified | `53fc4799c184...` | 0 bit flips | **PASS** |
| **Legacy Work Orders** | 15 monolithic docs | 15 unbundled | 0 unmapped | **100.0% Valid** |
| **Derived Customer Candidates** | 17 source references | 15 unique entities | 1 ambiguous record | **94.1% Clean** |
| **Customer Portals** | 2 portal configurations | 2 matched to orders | 0 orphaned portals | **100.0% Valid** |
| **Finance Payments (Receipts)**| 1 standalone receipt | 1 matched to ledger | 0 orphan payments | **100.0% Valid** |
| **Team Members** | 2 unique staff profiles | 2 mapped | 1 redundant duplicate doc | **100.0% Resolved** |
| **Work Order Events** | 18 event schedules | 18 unbundled | 0 orphan events | **100.0% Valid** |
| **Work Order Deliverables** | 165 deliverable items | 165 unbundled | 0 orphan deliverables | **100.0% Valid** |
| **Financial Reconciled Portfolio**| ₹4,90,620.00 invoiced | ₹4,90,620.00 reconciled | ₹0.00 variance | **100.0% Balanced** |

---

## 2. Extraction Inventory & Source Provenance

Extraction was executed deterministically against snapshot `snap-20261003-legacy-core` (derived from logical export baseline in `supabase/backups/2026-08-06/logical/`).

| Collection Name | Raw File Size | Legacy Storage Format | Record Count | Extracted Relational Target |
| :--- | :--- | :--- | :--- | :--- |
| `work_orders.json` | 94,073 bytes | Monolithic array (`id: 'main'`) | 15 orders | `work_orders`, `events`, `deliverables`, `payments` |
| `finance_payments.json`| 645 bytes | Monolithic array (`id: 'main'`) | 1 receipt | `payments` (Receipt RCT-2026-0001) |
| `customer_portals.json`| 2,168 bytes | Monolithic array (`id: 'main'`) | 2 portals | `customer_portals` (PIN auth records) |
| `team_members.json` | 7,235 bytes | Hybrid (docs + `id: 'main'`) | 4 records (2 unique) | `users`, `organization_memberships` |
| `business_profile.json`| 921,647 bytes | Monolithic array (`id: 'main'`) | 1 studio profile | `organizations`, `organization_settings` |
| `enquiries.json` | 2 bytes | Empty array `[]` | 0 records | `enquiries` |
| `client_requests.json` | 2 bytes | Empty array `[]` | 0 records | `client_requests` |
| `post_production.json` | 2 bytes | Empty array `[]` | 0 records | `post_production_jobs` |
| `settings.json` | 2 bytes | Empty array `[]` | 0 records | `tenant_settings` |
| `data_storage.json` | 2 bytes | Empty array `[]` | 0 records | `storage_quotas` |

---

## 3. Customer Derivation, Normalization & Deduplication

### 3.1 Entity Extraction Architecture
In legacy Firestore, **no dedicated `customers` collection existed**. Customer data was denormalized into every work order and enquiry. Customer entities were derived by scanning all work order candidate records and customer portals through `server/etl/customerNormalizer.js`.

The normalizer applies:
1. **Phone Standardization:** Strips international prefixes (`+91`), trunk zeros (`0`), hyphens, and whitespace, enforcing standard 10-digit Indian mobile formats.
2. **Email Canonicalization:** Trims whitespace and enforces lowercasing.
3. **Deterministic Identity Generation:** UUID generation seeded deterministically with tenant ID and normalized primary identifier.

### 3.2 Deduplication Classification Results

```
TOTAL SOURCES SCANNED : 17
├── EXACT MATCHES     : 2  (100% confidence by primary phone)
├── LIKELY DUPLICATES : 0  (fuzzy/partial matches)
├── AMBIGUOUS MATCHES : 1  (identical name with conflicting phones)
└── UNMATCHED UNIQUE  : 14 (distinct individuals)
---------------------------------------------------------
TOTAL UNIQUE CUSTOMERS CREATED: 15
```

### 3.3 Detailed Audit of Matching Decisions

#### Exact Matches (Resolved Without Duplication)
1. **Prem Actor**
   - Source 1: Work Order `wo-1785920742092` (Phone: `9972501008`)
   - Source 2: Customer Portal `prt-wo-2025-915` (Phone: `9972501008`)
   - **Resolution:** `EXACT_MATCH` (Confidence 1.0). Merged into unified customer entity `818e8944-633b-4a0a-8584-337093a55bd9`.
2. **Swetha**
   - Source 1: Work Order `wo-1785853783806` (Phone: `9972231298`, Alt: `9972501008`)
   - Source 2: Customer Portal `prt-1785854523327` (Phone: `9972231298`)
   - **Resolution:** `EXACT_MATCH` (Confidence 1.0). Merged into unified customer entity `b15785fc-0459-4bfd-8f23-83df4be1cc30`.

#### Ambiguous Match Isolation (Zero Auto-Merge Enforced)
- **Customer Name:** `Maseeha`
  - Record A: Work Order `wo-1785912419464` (Created: 2026-08-05, Phone: `9535408514`, Net: ₹18,000)
  - Record B: Work Order `wo-1785838663401` (Created: 2026-08-04, Phone: `7204031353`, Net: ₹18,000)
  - **Quality Evaluation:** While both records share the customer name "Maseeha", their contact phone numbers are completely different (`9535408514` vs `7204031353`).
  - **Action Taken:** Strictly followed engineering directive. **AUTOMATIC MERGE WAS REFUSED**. Two distinct customer entities were created (`8b556b63-04ae-4b08-8b5e-04983b6b158c` and `35e6ff44-5af7-4367-85f0-f2ff1c26419b`). Record B was flagged as `AMBIGUOUS` with note: `Identical name 'Maseeha' but conflicting phones (Existing: 9535408514 vs Candidate: 7204031353)`. This requires studio operator confirmation in Phase 3B.

---

## 4. Work Order Deconstruction & Structural Integrity

### 4.1 Structural Unbundling
Legacy work orders were stored as giant monolithic documents containing nested arrays for `events`, `deliverables`, and `payment.ledger`. `server/etl/workOrderMapper.js` unbundled each record into relational Phase 2A tables:

```
Legacy Work Order (wo-1785920742092)
├── work_orders (Core Order: WO-2025-915)
├── work_order_events (Wedding, Reception, Pre-wedding schedules)
├── work_order_deliverables (11 checklist milestones)
└── staff_assignments (Lead & crew allocations)
```

### 4.2 Structural Validation Findings
- **Total Work Orders Processed:** 15
- **Foreign Key Resolvability:** 100% (15 out of 15 work orders successfully linked to a verified customer entity).
- **Orphan Work Orders:** 0.
- **Total Sub-Events Unbundled:** 18 events.
- **Total Deliverable Checklist Milestones Unbundled:** 165 milestones.
- **Missing Date Fields:** 0. All work orders contain valid `booking_date` or `created_at` timestamps.

---

## 5. Critical Legacy Data Hygiene Deficiencies

Our extraction audit uncovered four critical data hygiene deficiencies in the legacy architecture that must be addressed during Phase 3B transformation:

### 5.1 Defect DQ-01: Monolithic Document Anti-Pattern
- **Location:** Firestore collections `work_orders`, `business_profile`, `customer_portals`, `finance_payments`.
- **Finding:** Instead of storing one document per work order, the entire collection of 15 orders was packed into a single document with `id: 'main'`.
- **Impact:** Any concurrent edit by two studio operators overwrote the other's changes completely.
- **Remediation:** Relational normalization into individual PostgreSQL rows in Phase 3B.

### 5.2 Defect DQ-02: Plaintext Password Exposure in Legacy Backups
- **Location:** `supabase/backups/2026-08-06/logical/team_members.json`.
- **Finding:** Legacy records for `acc_admin_owner` and `acc_1785937951140` contained `"password_hash": "Password@123"` and `"plain_temp_password": "Password@123"`.
- **Impact:** High severity credential exposure in legacy backups.
- **Remediation:** In Phase 2B, all credentials were moved to PostgreSQL `password_credentials` with Argon2id hashing. The ETL extractor completely discards these plaintext password fields during dry-run staging.

### 5.3 Defect DQ-03: Severe Base64 Redundancy in Business Profile
- **Location:** `supabase/backups/2026-08-06/logical/business_profile.json`.
- **Finding:** The business profile JSON is 921 KB in size because the exact same 172 KB base64 PNG logo string was copied into 4 separate fields: `logo_url`, `dark_logo_url`, `white_logo_url`, and `favicon_url`.
- **Impact:** 75% wasted storage volume; 921 KB transferred on every studio page load.
- **Remediation:** Phase 3A document deduplication identified identical SHA-256 (`a973b1018411d761...`). In Phase 4, the asset will be stored once in Cloudflare R2 and referenced via lightweight CDN URLs.

### 5.4 Defect DQ-04: Lack of Unique Customer Keys
- **Location:** Legacy CRM frontend work order form.
- **Finding:** Customer names were entered freeform with no canonical customer selection.
- **Impact:** Multiple spellings, missing emails, and phone number mismatches.
- **Remediation:** Phase 2B Customer Master API (`/api/v1/customers`) now enforces tenant-scoped customer records.

---

## 6. Phase 3A Data Quality Conclusion & Recommendation

The legacy dataset of 15 work orders, 18 events, 165 deliverables, and 18 payment ledger transactions is structurally intact and mathematically consistent. Zero foreign key orphans exist. All financial equations balance to zero variance.

**Recommendation:** The extracted data quality is **APPROVED** for dry-run reconciliation. Proceed to verify field-by-field migration mapping in `TRUFOCUS_PHASE_3A_MIGRATION_MAPPING.md`.
