# TRUFOCUS STUDIO ERP — IMPLEMENTATION ROADMAP & MIGRATION SPECIFICATION
**Document Reference:** TRUFOCUS-ROADMAP-2026-v2.0  
**Version:** 2.1.0 (Production Master — Post-Review V2)  
**Status:** PROPOSED & AWAITING ARCHITECTURAL SIGN-OFF  
**Architect:** Antigravity Senior Architecture, QA & DevOps Council  

---

## 1. PHASED IMPLEMENTATION TIMELINE

```
+---------------------------------------------------------------------------------------------------------+
| PHASE 1: EMERGENCY SECURITY HARDENING & SECRET SANITATION (Days 1 - 3)                                  |
| - Revoke exposed GitHub Personal Access Token (PAT) and re-link remote with SSH deploy key             |
| - Strip hardcoded plaintext passwords, demo hashes, and mock token minting from auth.ts                |
| - Rotate Supabase and Firebase keys; lock down public Firestore rules                                  |
+---------------------------------------------------------------------------------------------------------+
                                                     |
                                                     v
+---------------------------------------------------------------------------------------------------------+
| PHASE 2: POSTGRESQL DATABASE & FASTIFY CORE BACKEND API (Days 4 - 10)                                   |
| - Deploy PostgreSQL 16 schema on Supabase / Managed RDS with RLS policies and indexes                  |
| - Scaffold Fastify TypeScript backend API (/server) with Zod validation & Pino logging                 |
| - Implement Argon2id password hashing, JWT access tokens, and genuine HttpOnly refresh cookies          |
| - Build TenantContext middleware and RBAC permission guards                                            |
+---------------------------------------------------------------------------------------------------------+
                                                     |
                                                     v
+---------------------------------------------------------------------------------------------------------+
| PHASE 3: DATA EXTRACTION, NORMALIZATION & MIGRATION ENGINE (Days 11 - 15)                               |
| - Build automated Migration CLI (scratch/migrate_legacy_data.ts) with zero data loss                   |
| - Ingest and parse monolithic Firestore arrays (work_orders/main, enquiries/main, finance_payments/main)|
| - Ingest browser LocalStorage direct sales invoices and Base64 document attachments                     |
| - Normalize and seed PostgreSQL tables (tenants, customers, work_orders, events, invoices, ledger)      |
| - Execute dry-run reconciliation script to verify 100% record parity                                   |
+---------------------------------------------------------------------------------------------------------+
                                                     |
                                                     v
+---------------------------------------------------------------------------------------------------------+
| PHASE 4: FRONTEND CLIENT & STATE LAYER REFACTOR (Days 16 - 22)                                         |
| - Eliminate FirestoreQueryBuilder adapter and direct browser database SDK calls                        |
| - Integrate TanStack React Query v5 for server state caching and optimistic updates                    |
| - Build standalone /customers directory screen and integrate customer master with Work Orders          |
| - Connect Direct Sales, Settings, and Staff Gear assignments directly to REST API                      |
| - Update Work Orders CRUD with multi-device real-time sync (Supabase Realtime / WebSockets)             |
+---------------------------------------------------------------------------------------------------------+
                                                     |
                                                     v
+---------------------------------------------------------------------------------------------------------+
| PHASE 5: CLOUD OBJECT STORAGE & PAYMENT WEBHOOKS (Days 23 - 28)                                         |
| - Provision Cloudflare R2 / AWS S3 private storage bucket                                              |
| - Implement presigned upload/download endpoints; migrate Base64 files to S3                             |
| - Implement server-side Razorpay order creation and cryptographic webhook signature verification       |
| - Secure Customer Portal with 256-bit hashed tokens and legal signature audit logging                  |
+---------------------------------------------------------------------------------------------------------+
                                                     |
                                                     v
+---------------------------------------------------------------------------------------------------------+
| PHASE 6: QA AUTOMATION, CI/CD PIPELINE & PRODUCTION CUTOVER (Days 29 - 35)                              |
| - Build comprehensive test suites (Vitest unit tests, Supertest API tests, Playwright E2E tests)       |
| - Configure GitHub Actions CI/CD with Staging and Production deployment stages                         |
| - Execute multi-user concurrency stress tests and security penetration audit                           |
| - Final Go/No-Go verification and production DNS cutover                                               |
+---------------------------------------------------------------------------------------------------------+
```

---

## 2. LEGACY DATA EXTRACTION & FIELD-BY-FIELD MIGRATION MAPPING

The migration script reads historical data from both Firestore monolithic documents and browser LocalStorage backups, extracts embedded customer entities into first-class records, and maps them to normalized relational tables.

### 2.1 Monolithic Work Orders Mapping (`work_orders/main` -> Normalized Tables)

| Legacy Field (Firestore `work_orders/main[i]`) | Target PostgreSQL Table | Target Column | Transformation / Rule |
| :--- | :--- | :--- | :--- |
| *Fixed Value* | `tenants` | `id` | Assigned to primary studio tenant UUID |
| `customer.name` | `customers` | `name` | If phone exists, upsert; else create new customer record |
| `customer.phone` | `customers` | `phone` | Primary deduplication key |
| `customer.email` | `customers` | `email` | Mapped to customer record |
| `customer.address` | `customers` | `billing_address`| Mapped to customer record |
| `id` / `orderNumber` | `work_orders` | `order_number` | Preserved as human-readable order number |
| `customer_id` | `work_orders` | `customer_id` | Foreign key linked to newly created customer record |
| `eventType` | `work_orders` | `event_type` | String mapped (e.g., 'Wedding', 'Pre-Wedding') |
| `totalAmount` | `work_orders` | `total_amount` | Converted to `NUMERIC(14, 2)` |
| `advancePaid` | `work_orders` | `advance_paid` | Converted to `NUMERIC(14, 2)` |
| `balanceAmount` | `work_orders` | `balance_due` | Converted to `NUMERIC(14, 2)` |
| `status` | `work_orders` | `operational_status`| Mapped to valid enum values |
| `isArchived` | `work_orders` | `is_archived` | Boolean flag |
| `events[j].name` | `work_order_events` | `event_name` | Normalized into child event row |
| `events[j].date` | `work_order_events` | `event_date` | Parsed to ISO `DATE` |
| `events[j].venue` | `work_order_events` | `venue` | Text field |
| `deliverables[k].title` | `work_order_deliverables`| `title` | Normalized into child deliverable row |
| `deliverables[k].status`| `work_order_deliverables`| `status` | Mapped to post-production workflow enum |

### 2.2 Direct Sales Invoices Mapping (LocalStorage `trufocus_crm_direct_sales_invoices_v1`)

| Legacy LocalStorage Field | Target Table | Target Column | Transformation / Rule |
| :--- | :--- | :--- | :--- |
| `invoiceNumber` | `invoices` | `invoice_number` | Preserved |
| *Fixed* | `invoices` | `invoice_type` | Set to `'direct_sale'` |
| `clientName` / `clientPhone`| `customers` | `name`, `phone` | Upserted to customer master; foreign key linked |
| `total` | `invoices` | `total_amount` | Mapped to invoice total |
| `items[m]` | `invoice_items` | `description`, `amount`| Normalized into invoice line items |
| `status` | `invoices` | `status` | Mapped to `'paid'` or `'issued'` |
| `payments[n]` | `payments` | `amount`, `method` | Mapped to payment transaction records |

### 2.3 Base64 Files & Attachments Mapping (LocalStorage `STORAGE_DOCUMENTS_KEY`)

| Legacy Base64 Storage | Migration Target | Target Column | Migration Process |
| :--- | :--- | :--- | :--- |
| Data URL `data:application/pdf;base64,...` | Cloudflare R2 / S3 | Object storage path | Decoded to binary buffer, uploaded to R2 bucket, URL saved in `file_storage_objects` |
| `documentName` | `file_storage_objects` | `file_name` | Preserved |
| `fileSize` | `file_storage_objects` | `file_size_bytes` | Calculated from decoded binary buffer |

---

## 3. AUTOMATED TESTING STRATEGY

To satisfy the non-negotiable principle (*"Do not claim a feature is complete until it has been tested"*), the target architecture embeds an automated testing pyramid.

```mermaid
flowchart TD
    E2E["Playwright End-to-End Tests (Critical User Journeys)
- Login & Session Restoration across Refresh
- Full Order Booking & Invoice Generation
- Customer Portal Contract Signing
- Multi-User Concurrent Edit Collision Test"]
    Integration["Supertest / Fastify API Integration Tests
- Tenant RLS Data Isolation Tests
- RBAC Permission Matrix Checks
- Razorpay Webhook Signature Verification
- Presigned S3 Upload Flow"]
    Unit["Vitest Unit Tests
- GST / Tax Calculation Logic
- Double-Entry Ledger Debit/Credit Balances
- Zod Schema Validations
- Argon2id Password Hash Utilities"]

    E2E --> Integration
    Integration --> Unit
```

### 3.1 Test Execution Gates
1. **Pull Request Gate**:
   - `npm run lint`: Oxlint / ESLint zero error policy.
   - `npm run typecheck`: `tsc --noEmit` zero type warning policy.
   - `npm run test:unit`: Vitest unit tests must achieve 100% pass rate.
   - `npm run test:api`: Fastify integration tests verifying RLS tenant isolation.
2. **Staging Deployment Gate**:
   - Automated deployment of backend and frontend to Staging.
   - `npx playwright test`: Playwright suite against staging cluster.
   - Financial ledger balance verification check (`SUM(debits) === SUM(credits)`).
3. **Production Approval Gate**:
   - Manual approval gate triggered only after 100% test green status.

---

## 4. DEPLOYMENT & ENVIRONMENT STRATEGY

### 4.1 Tri-Environment Topology

| Environment | Purpose | Database | Storage | Frontend Host | Backend Host |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Development** | Local engineering | Local Docker PG 16 | MinIO (Local S3) | Vite (`localhost:5173`) | Fastify (`localhost:3001`) |
| **Staging** | Pre-production testing | Supabase Staging DB | Cloudflare R2 (Staging) | Netlify / Cloudflare Pages | Railway / Fly.io / AWS ECS |
| **Production** | Live studio operations | Supabase Production DB | Cloudflare R2 (Prod) | Netlify / Cloudflare Pages | Railway / Fly.io / AWS ECS |

### 4.2 Automated CI/CD Pipeline (GitHub Actions)

```mermaid
flowchart LR
    Push["Git Push to main / PR"] --> Lint["1. Lint & Typecheck"]
    Lint --> Unit["2. Vitest Unit Tests"]
    Unit --> API["3. Fastify API Tests (PG Test Container)"]
    API --> DeployStaging["4. Deploy to Staging Environment"]
    DeployStaging --> E2E["5. Playwright E2E Tests (Against Staging)"]
    E2E --> ManualApproval{"6. Production Approval Gate"}
    ManualApproval -->|Approved| DeployProd["7. Production Deploy & DB Migration"]
```

---

## 5. VERIFICATION GATES & SIGN-OFF CRITERIA

Each phase requires formal sign-off against strict criteria before progressing:

- **Phase 1 Gate**: Git history cleansed of PAT; `auth.ts` completely free of plaintext passwords; 0 secrets in client bundles.
- **Phase 2 Gate**: PostgreSQL schema deployed with RLS; Fastify API tests prove cross-tenant queries return 0 records; HttpOnly refresh cookies verified.
- **Phase 3 Gate**: Migration script exports all legacy orders without data loss; reconciliation audit confirms 100% financial and customer parity.
- **Phase 4 Gate**: Multi-device sync verified (editing work order on Machine A updates Machine B in real-time); standalone `/customers` screen fully operational; LocalStorage business persistence completely eradicated.
- **Phase 5 Gate**: PDF and image uploads successfully stored in R2 bucket; Razorpay simulated/live webhook validates HMAC signature before marking payment success.
- **Phase 6 Gate**: Playwright test suite passes; load testing handles 100 concurrent requests without error; zero P0/P1 security defects.


---

## 6. RIGOROUS SECRET REVOCATION & ROTATION PROCEDURE (PHASE 1 SPECIFICATION)

The security remediation protocol strictly distinguishes between **Credential Removal** (deleting strings from source files) and **Credential Revocation** (invalidating credentials at the upstream identity provider).

Removing an exposed secret from a local file or git commit does **NOT** prevent an attacker from continuing to use the compromised credential. Every exposed secret must follow the mandatory 7-Step Lifecycle:

```mermaid
flowchart LR
    D["1. DISCOVER
Catalog secret & commit hash"] --> R["2. REVOKE
Invalidate at upstream provider"]
    R --> ROT["3. ROTATE
Generate fresh key pair"]
    ROT --> U["4. UPDATE STORE
Store in secure cloud env"]
    U --> REM["5. REMOVE FROM SRC
Purge strings from code"]
    REM --> S["6. SCAN REPO
Run Gitleaks / TruffleHog"]
    S --> V["7. VERIFY BUNDLE
Inspect client dist/ assets"]
```

### 6.1 Concrete Execution Matrix for Trufocus Secrets

| Secret Asset | Discovery Location | Immediate Revocation Action (Provider) | Upstream Rotation Target | Source Cleansing Action |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Personal Access Token (PAT)** | Embedded in `.git/config` remote origin URL | Log in to **GitHub.com -> Settings -> Developer Settings -> Personal Access Tokens** and click **"Revoke"** immediately. | Generate SSH Deploy Key with read-only repository permissions. | Strip PAT from local `.git/config`; switch origin to `git@github.com:...`. |
| **Master Admin Plaintext Passwords** | `src/services/firebase/auth.ts` | Invalidate all active sessions in Firestore `sessions` collection. | Enforce Argon2id password hash generation on backend. | Delete all hardcoded plaintext passwords, demo hashes, and mock token minting code. |
| **Supabase Service / Anon Keys** | `.env.local` | Regenerate API keys in **Supabase Dashboard -> Settings -> API**. | Store in backend `.env` only. | Purge from `.env.local` and client bundle. |
| **Firebase SDK Client Keys** | `src/services/firebase/client.ts` | Restrict Firebase API keys in Google Cloud Console to specific authorized domains. | Lock Firestore security rules to `allow read, write: if false;`. | Decommission Firebase SDK entirely in Phase 4. |

---

## 7. AUTOMATED IDEMPOTENCY & CROSS-TENANT TEST GATES

Before any build is promoted to Staging or Production, the following automated test suites must pass 100%:

### 7.1 Duplicate Webhook & Idempotency Test Suite
1. **Test-Webhook-Duplicate**: Dispatch identical Razorpay webhook payload twice concurrently.
   - *Verification*: Only 1 payment record created; only 1 invoice balance update; second request returns HTTP 200 OK with zero duplicate mutations.
2. **Test-Payment-Race**: Simulate two simultaneous payment attempts on the same work order.
   - *Verification*: PostgreSQL row locking prevents double-credit on the customer's ledger.

### 7.2 Cross-Tenant Security Verification Gate
- Automated tests run against two sandboxed tenants (`tenant_alpha` and `tenant_beta`).
- Tests execute full suite: `SEC-TEST-01` through `SEC-TEST-05` defined in `TRUFOCUS_MULTI_TENANT_ARCHITECTURE.md`.
- Any data leakage immediately fails the CI pipeline with code 1.
