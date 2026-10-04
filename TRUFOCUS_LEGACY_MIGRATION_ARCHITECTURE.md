# TRUFOCUS STUDIO ERP — LEGACY CLIENT & LOCALSTORAGE MIGRATION ARCHITECTURE
**Document Reference:** TRUFOCUS-MIG-2026-v2.0  
**Version:** 2.0.0 (Production Master)  
**Status:** SPECIFIED & READY FOR REVIEW  
**Lead Architect:** Antigravity Senior Database & Migration Engineering Council  

---

## 1. THE PROBLEM: BROWSER-TRAPPED BUSINESS DATA

The technical audit revealed that critical studio business records are stored exclusively inside the browser's `localStorage`:
1. **Direct Billing Invoices**: Saved under `trufocus_crm_direct_sales_invoices_v1`.
2. **Business & Studio Documents**: Base64 encoded PDF contracts and deliverable proofs stored under `STORAGE_DOCUMENTS_KEY`.
3. **Equipment & Gear Masters**: Stored in client memory and browser storage.
4. **App Settings & Masters**: Tax settings, quotation templates, and business profiles stored locally.
5. **Locally Cached Work Orders & Enquiries**: Transient local state that may contain offline edits not yet synchronized with the cloud.

### The Architectural Reality
**The backend server cannot directly inspect, query, or extract data from a user's browser LocalStorage.**  
Therefore, a dedicated **Legacy Client-Side Migration Tool & Ingestion Pipeline** must be built to safely extract, validate, package, upload, verify, and import this data into the authoritative PostgreSQL database without silent overwrites or data loss.

---

## 2. END-TO-END MIGRATION PIPELINE

```mermaid
flowchart TD
    subgraph BrowserClient ["Staff Browser (Chrome / Edge / Firefox)"]
        LS["Browser LocalStorage
- Direct Sales Invoices
- Base64 Attachments
- Gear Masters & Settings
- Cached Work Orders"]
        Scanner["1. Client-Side Migration Inspector Component
- Scans all trufocus_* keys
- Calculates checksums & counts
- Identifies schema version"]
        Packager["2. Migration Package Assembler
- Validates structure via client Zod
- Converts Base64 files to binary blobs
- Signs package with client timestamp"]
        Uploader["3. Secure Transfer Agent
- Authenticates with Admin session
- Uploads package to /api/v1/migration/import
- Uploads large blobs directly to R2"]
    end

    subgraph BackendAPI ["Authoritative Backend (Fastify API)"]
        Receiver["4. Ingestion & Pre-Validation Guard
- Verifies Admin / Tenant Owner role
- Validates package checksum
- Enforces tenant_id binding"]
        Staging["5. Staging Schema Ingestion
- Writes to temp migration staging tables
- Executes duplicate detection
- Checks foreign key references"]
        Reconciler["6. Reconciliation & Collision Engine
- Detects existing records by number/hash
- Flags ambiguous records for review
- Calculates pre-commit financial totals"]
    end

    subgraph PostgreSQL ["PostgreSQL Relational DB"]
        Audit["7. ACID Import Transaction
- Inserts into customers, invoices, equipment
- Attaches R2 file references
- Writes immutable audit log"]
    end

    subgraph ReportReview ["Verification & UI Feedback"]
        Report["8. Detailed Migration Reconciliation Report
- Records imported vs rejected
- Financial sum verification
- Ambiguous records resolution UI"]
    end

    LS --> Scanner
    Scanner --> Packager
    Packager --> Uploader
    Uploader --> Receiver
    Receiver --> Staging
    Staging --> Reconciler
    Reconciler --> Audit
    Audit --> Report
```

---

## 3. COMPONENT SPECIFICATIONS

### 3.1 Client-Side Migration Inspector & Packager
- **Location**: `src/features/migration/LegacyMigrationModal.tsx` and `src/features/migration/legacyStorageExtractor.ts`.
- **Trigger**: Displayed automatically to logged-in Tenant Owners/Admins when legacy `trufocus_*` keys are detected in the browser.
- **Extraction Inventory**:
  - `trufocus_crm_direct_sales_invoices_v1` -> Array of direct billing invoices.
  - `STORAGE_DOCUMENTS_KEY` -> Array of document objects with Base64 strings.
  - `trufocus_equipment_catalog` -> Array of camera and gear definitions.
  - `trufocus_studio_business_profile` -> Studio metadata, GST, address.
  - `trufocus_crm_work_orders_v1` -> Local cache of work orders (checked for offline unsynced orders).
- **Client-Side Sanitation**:
  - Validates each entity against client Zod schemas (`LegacyDirectInvoiceSchema`, `LegacyDocumentSchema`).
  - Separates heavy Base64 files (>500KB) into separate multipart chunks uploaded directly to Cloudflare R2 staging buckets to prevent HTTP payload timeouts.
  - Generates a SHA-256 package hash.

### 3.2 Backend Ingestion & Pre-Validation Endpoint
- **Route**: `POST /api/v1/migration/upload-legacy-package`
- **Auth Guard**: Strictly restricted to `tenant_owner` or `super_admin`.
- **Tenant Context**: Automatically injected from the verified session (`context.tenantId`).
- **Validation Rules**:
  - Package signature and SHA-256 match.
  - Every entity is checked for mandatory fields (dates, amounts, customer identifiers).
  - Malformed records are isolated into an `unprocessed_records` array with line-by-line syntax errors.

### 3.3 Reconciliation & Collision Handling Rules
To adhere to the principle: **"Never silently overwrite, never silently delete"**:

1. **Customer Records**:
   - Primary matching key: Sanitized 10-digit phone number (`phone`).
   - If customer exists: Link legacy invoices/orders to existing `customer_id`. Do NOT overwrite name or address unless explicitly chosen by user.
   - If customer does not exist: Create new customer record in `customers` table.
2. **Direct Sales Invoices**:
   - Primary matching key: `invoice_number`.
   - If `invoice_number` already exists in PostgreSQL:
     - Compare total amount and transaction date.
     - If identical: Mark as duplicate, skip with warning in report.
     - If conflicting amounts: Quarantine record into `migration_quarantine` table for manual administrative review.
   - If `invoice_number` is new: Insert into `invoices` and `invoice_items`, create offsetting `ledger_entries` record.
3. **Base64 Documents**:
   - Decode Base64 string to binary buffer on backend/worker.
   - Upload binary buffer to Cloudflare R2: `/tenants/{tenant_id}/migrated_docs/{file_hash}.pdf`.
   - Insert row into `file_storage_objects` linked to the corresponding customer or work order.
   - Once confirmed, instruct the client to safely purge the Base64 key from `localStorage`.

---

## 4. RECONCILIATION REPORT SPECIFICATION

Upon completion of the migration run, the API returns a comprehensive, auditable JSON report rendered in the UI:

```json
{
  "migration_id": "mig_8f2b1a9c-4d3e-4f5a-8b1c-2d3e4f5a6b7c",
  "tenant_id": "9b1deb4d-7f2e-4b6a-8c3d-1e2f3a4b5c6d",
  "executed_by": "owner@trufocusphotos.com",
  "executed_at": "2026-10-02T20:15:00.000Z",
  "summary": {
    "total_records_detected": 48,
    "total_records_imported": 46,
    "total_duplicates_skipped": 2,
    "total_records_quarantined": 0,
    "total_errors": 0
  },
  "financial_reconciliation": {
    "legacy_direct_sales_total": 145000.00,
    "postgresql_imported_total": 145000.00,
    "variance": 0.00,
    "status": "BALANCED_VERIFIED"
  },
  "entity_breakdown": {
    "customers_created": 12,
    "customers_linked": 4,
    "invoices_imported": 16,
    "equipment_imported": 8,
    "documents_uploaded_to_r2": 6
  },
  "duplicates": [
    {
      "entity": "invoice",
      "identifier": "INV-DS-2026-001",
      "reason": "Invoice number and transaction hash identical to existing PostgreSQL record"
    }
  ],
  "quarantined_for_review": []
}
```

---

## 5. CLIENT STORAGE PURGE PROTOCOL

To ensure data safety:
1. **No Automatic Purge on Upload**: Client `localStorage` is NOT deleted when the file is sent.
2. **Post-Verification Confirmation**: Only after the server returns `status: "BALANCED_VERIFIED"` and the user clicks **"Confirm & Clear Legacy Cache"** does the client remove the migrated keys.
3. **Local JSON Backup**: Before deleting any key, the client automatically triggers a browser download of `trufocus_legacy_backup_<timestamp>.json`, guaranteeing the user has an offline copy of their raw historical data.
