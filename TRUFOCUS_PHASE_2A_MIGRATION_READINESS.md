# TRUFOCUS STUDIO ERP — PHASE 2A LEGACY MIGRATION READINESS SPECIFICATION
**Document Reference:** TRUFOCUS-PHASE-2A-MIG-2026-v1.0  
**Status:** MIGRATION READY (NO DATA MIGRATED YET)  
**Date:** October 2, 2026  
**Execution Authority:** Antigravity Senior Database & Migration Engineering Council  

---

## 1. MANDATE & MIGRATION STATUS

> [!IMPORTANT]
> **NO LEGACY DATA HAS BEEN MIGRATED OR MODIFIED IN PHASE 2A.**  
> Google Cloud Firestore (`trufocus-crm`) and browser LocalStorage remain the active, live systems for daily business operations.  
> This specification defines the rigorous extraction, transformation, validation, and cutover strategy that will be executed ONLY when explicitly authorized in a subsequent migration phase.

---

## 2. LEGACY DATA SOURCE INVENTORY

The technical audit identified disparate storage mechanisms containing business-critical historical data:

| Source System | Storage Location | Entity Type | Data Structure | Critical Risks |
|---|---|---|---|---|
| **Firestore** | `trufocus-crm/work_orders/main` | Work Orders | Monolithic array of JSON objects | Monolithic 1MB limit; array overwrite risk |
| **Firestore** | `trufocus-crm/enquiries/main` | Enquiries | Monolithic array of JSON objects | Unindexed lead store; no foreign keys |
| **Firestore** | `trufocus-crm/quotations/main` | Quotations | Monolithic array of JSON objects | Pricing discrepancies; orphaned items |
| **Firestore** | `trufocus-crm/users/accounts` | Employees & Staff | Monolithic JSON document | Unhashed/legacy passwords; no tenant scope |
| **LocalStorage** | `trufocus_work_orders` | Local Work Orders | Stringified JSON array | Siloed to single browser; easily wiped |
| **LocalStorage** | `trufocus_direct_sales` | Direct Billing | Stringified JSON array | Financial transactions stored in browser only |
| **LocalStorage** | `trufocus_equipment_items` | Gear Catalog | Stringified JSON array | Unsynchronized gear availability |
| **LocalStorage** | `trufocus_crm_settings` | Studio Settings | JSON configuration object | Studio GST, bank details, terms |

---

## 3. TARGET RELATIONAL DESTINATION MAPPING

```mermaid
flowchart LR
    subgraph LegacySources ["Legacy Data Sources"]
        FS_WO["Firestore: work_orders/main"]
        LS_DB["LocalStorage: direct_sales"]
        FS_ENQ["Firestore: enquiries/main"]
        FS_QUO["Firestore: quotations/main"]
        FS_USR["Firestore: users/accounts"]
    end

    subgraph ETLPipeline ["Phase 3 ETL Pipeline (Dry-Run Validated)"]
        DEDUP["Customer Deduplicator & Normalizer"]
        UNBUNDLE["Work Order Entity Unbundler"]
        LEDGER_GEN["Double-Entry Ledger Generator"]
    end

    subgraph RelationalPG ["Target PostgreSQL Schema (Phase 2A Foundation)"]
        PG_CUST["customers (Customer Master)"]
        PG_WO["work_orders"]
        PG_EVT["work_order_events"]
        PG_DEL["work_order_deliverables"]
        PG_INV["invoices & invoice_items"]
        PG_PAY["payments & payment_allocations"]
        PG_LED["ledger_entries (Immutable)"]
    end

    FS_WO --> DEDUP --> PG_CUST
    FS_WO --> UNBUNDLE --> PG_WO
    FS_WO --> UNBUNDLE --> PG_EVT
    FS_WO --> UNBUNDLE --> PG_DEL
    FS_WO --> UNBUNDLE --> PG_INV
    FS_WO --> UNBUNDLE --> PG_PAY
    LS_DB --> UNBUNDLE --> PG_INV
    LS_DB --> UNBUNDLE --> PG_PAY
    PG_PAY --> LEDGER_GEN --> PG_LED
    PG_INV --> LEDGER_GEN --> PG_LED
```

### 3.1 Entity-by-Entity Transformation Logic

#### A. Customer Master Creation (`customers`)
- **Problem in Legacy**: Customers were never stored as independent entities. Customer names and phone numbers were duplicated inside individual work orders and enquiries.
- **Transformation Strategy**:
  1. Extract all customer records from `work_orders`, `enquiries`, and `direct_sales`.
  2. Normalize mobile numbers to standard E.164 / 10-digit Indian standard (`+91` stripped, whitespace/hyphens removed).
  3. Deduplicate on `(tenant_id, normalized_mobile)`.
  4. Auto-generate sequential customer codes: `CUST-0001`, `CUST-0002`...
  5. Calculate aggregate `total_spend` from all historical work orders and direct sales.
  6. Insert into `customers` master table.

#### B. Work Order Unbundling (`work_orders`, `work_order_events`, `work_order_deliverables`)
- **Problem in Legacy**: Work orders contained nested arrays of shoot dates, locations, deliverable checklists, and staff assignments in a single document.
- **Transformation Strategy**:
  1. Extract root work order attributes into `work_orders` (`id`, `order_number`, `customer_id`, `total_amount`, `advance_paid`, `balance_due`, `operational_status`).
  2. Extract event/shoot dates into individual rows in `work_order_events` with `work_order_id`, `event_date`, `venue`, and `studio_room`.
  3. Extract post-production milestones (Traditional Photos, Cinematic Film, Photo Album) into rows in `work_order_deliverables` with status and target dates.
  4. Preserve archived work order states with `is_archived = true` and `archived_at`.

#### C. Direct Billing Reconciliation (`invoices`, `payments`, `ledger_entries`)
- **Problem in Legacy**: Direct Billing transactions were stored in browser `localStorage.getItem('trufocus_direct_sales')` without relational linkage to invoices or accounting books.
- **Transformation Strategy**:
  1. Export local browser direct sales records via client sync export tool.
  2. Resolve customer by phone or create new customer master entry.
  3. Generate formal `invoices` row with `invoice_type = 'direct_sale'` and matching line items in `invoice_items`.
  4. Generate matching `payments` record for received amounts.
  5. Generate double-entry `ledger_entries`:
     - **Credit**: Sales Revenue / Direct Billing Revenue
     - **Debit**: Cash & Bank / Accounts Receivable

---

## 4. IDENTITY MATCHING & FOREIGN KEY RECONCILIATION

### 4.1 Synthetic Key Generation & Mapping Table
To ensure that legacy IDs (e.g., `wo-1790939146435` or Firestore document IDs) retain full relational integrity during migration:
- An ETL migration map table (`_migration_id_map`) tracks:
  ```sql
  CREATE TABLE _migration_id_map (
      legacy_system VARCHAR(32), -- 'firestore', 'localstorage'
      legacy_collection VARCHAR(64),
      legacy_id VARCHAR(128),
      postgres_table VARCHAR(64),
      postgres_uuid UUID PRIMARY KEY,
      migrated_at TIMESTAMPTZ DEFAULT NOW()
  );
  ```
- Any foreign key referencing an old ID is resolved via this lookup table before insertion into PostgreSQL.

### 4.2 Handling Duplicate & Conflicting Records
- **Conflicting Customer Names**: If the same mobile number is associated with slight name variations (e.g. "Rahul Sharma" vs "Rahul S"), the most complete name is chosen, and the variation is appended to `customers.notes`.
- **Duplicate Order Numbers**: If an order number collision occurs between Firestore and LocalStorage, the record with the most recent `updatedAt` timestamp is treated as authoritative, and the secondary record receives a suffix (`-DUP1`).

---

## 5. FINANCIAL CHECKSUM & AUDIT RECONCILIATION

Before any legacy data can be approved as migrated:
1. **Gross Revenue Checksum**:
   $$\sum \text{Legacy Order Totals} + \sum \text{Legacy Direct Sales} = \sum \text{PostgreSQL Invoice Totals}$$
2. **Cash Collected Checksum**:
   $$\sum \text{Legacy Advances Received} + \sum \text{Legacy Payments} = \sum \text{PostgreSQL Payment Totals}$$
3. **Double-Entry Balance Verification**:
   $$\sum \text{Debit Ledger Entries} - \sum \text{Credit Ledger Entries} = 0$$
   Any imbalance $\neq 0.00$ halts the migration pipeline immediately.

---

## 6. DRY-RUN VALIDATION & CUTOVER PROTOCOL

The migration will follow a strict 4-step execution gate:

```
[STEP 1: SNAPSHOT] -> [STEP 2: DRY RUN] -> [STEP 3: RECONCILIATION] -> [STEP 4: FINAL CUTOVER]
```

1. **Step 1: Immutable Snapshot**:
   - Full JSON dump of all Firestore collections and LocalStorage exports archived to timestamped cold storage (`backups/legacy_snapshot_20261002.json.gz`).
2. **Step 2: Staging Dry-Run**:
   - The ETL script runs against an isolated PostgreSQL staging database.
   - All foreign keys, constraints, and triggers are exercised.
3. **Step 3: Automated Validation**:
   - The checksum script runs. 100% data fidelity required.
4. **Step 4: Maintenance Window & Cutover**:
   - Firestore write rules disabled (read-only).
   - Final delta ETL executed.
   - Application switches authoritative traffic to PostgreSQL backend.

---

## 7. ROLLBACK & FAIL-SAFE STRATEGY

Because Phase 2A made **zero modifications** to Firestore or LocalStorage:
- **Immediate Rollback**: If any failure occurs during future Phase 3 migration, the ERP simply continues reading from Firestore and LocalStorage with zero downtime and zero data loss.
- **PostgreSQL Reset**: The PostgreSQL database can be cleanly dropped or truncated using `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` and re-migrated cleanly from `00009_phase2a_multitenant_core.sql`.

---

**MIGRATION READINESS VERDICT:**  
The target relational schema is 100% prepared to ingest legacy Firestore and LocalStorage data. Migration tooling will proceed only upon explicit engineering authorization.
