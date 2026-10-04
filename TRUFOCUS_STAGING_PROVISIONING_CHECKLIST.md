# TRUFOCUS STUDIO ERP — STAGING PROVISIONING CHECKLIST
**Document Reference:** TRUFOCUS-STAGING-CHECKLIST-v1.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Classification:** OPERATIONAL PROVISIONING & VALIDATION CHECKLIST  
**Status:** `READY FOR HUMAN APPROVAL`  

---

## 1. PRE-PROVISIONING GOVERNANCE GATE

| Check ID | Task / Verification Step | Classification | Expected Evidence |
| :--- | :--- | :---: | :--- |
| **CHK-GOV-01** | Production Operational Council Review | `REQUIRES HUMAN APPROVAL` | Signed authorization or approval ticket acknowledging isolated staging scope. |
| **CHK-GOV-02** | Air-Gap Security Boundary Review | `VERIFIED` | Zero production database, Redis, R2, or DNS links in staging configuration. |
| **CHK-GOV-03** | Change Ticket Generation | `PLANNED` | Change Ticket `CHG-STAGING-2026-001` recorded in operational audit log. |

---

## 2. CLOUD INFRASTRUCTURE PROVISIONING

| Check ID | Task / Verification Step | Classification | Expected Evidence |
| :--- | :--- | :---: | :--- |
| **CHK-INF-01** | Provision Staging Cloud PostgreSQL | `REQUIRES INFRASTRUCTURE` | Fresh database instance `trufocus_staging` initialized; SSL required (`sslmode=require`). |
| **CHK-INF-02** | Apply Schema Migration & FORCE RLS | `REQUIRES INFRASTRUCTURE` | All 34 tables created; `FORCE ROW LEVEL SECURITY` active; triggers compiled. |
| **CHK-INF-03** | Provision Staging Redis Coordination | `REQUIRES INFRASTRUCTURE` | Staging Redis accessible via TLS; namespace prefix `trufocus:staging:` verified. |
| **CHK-INF-04** | Provision Staging R2 Object Storage | `REQUIRES INFRASTRUCTURE` | Bucket `trufocus-storage-staging` created; CORS policy permits `api-staging.trufocus.photos`. |
| **CHK-INF-05** | Provision Staging DNS CNAME Record | `REQUIRES INFRASTRUCTURE` | `api-staging.trufocus.photos` resolves to staging Fastify container ingress. |
| **CHK-INF-06** | Deploy Staging Fastify API Cluster | `REQUIRES INFRASTRUCTURE` | Fastify container active; `GET /health` returns HTTP 200 `{"status":"ok","env":"staging"}`. |

---

## 3. DATA SEEDING & ISOLATION VALIDATION

| Check ID | Task / Verification Step | Classification | Expected Evidence |
| :--- | :--- | :---: | :--- |
| **CHK-DAT-01** | Seed Synthetic Primary Staging Dataset | `PLANNED` | 1 tenant (`tenant_trufocus_staging`), 3 user accounts (Owner, Manager, Staff) created. |
| **CHK-DAT-02** | Seed Synthetic Business Operations | `PLANNED` | 5 customers, 2 enquiries, 2 quotations, 2 work orders, service lines, and events seeded. |
| **CHK-DAT-03** | Seed Synthetic Financial Transactions | `PLANNED` | 1 invoice, advance receipts, balanced ledger entries, and 1 direct POS transaction seeded. |
| **CHK-DAT-04** | Seed Customer Portal & Studio Booking | `PLANNED` | 1 customer portal token and 1 studio calendar booking initialized. |
| **CHK-DAT-05** | Multi-Tenant Isolation Test (Tenant A vs B) | `PLANNED` | Zero cross-tenant data leaks; Tenant A completely blocked from Tenant B records. |

---

## 4. NETLIFY FRONTEND CONFIGURATION & DEPLOYMENT

| Check ID | Task / Verification Step | Classification | Expected Evidence |
| :--- | :--- | :---: | :--- |
| **CHK-NET-01** | Configure `netlify.toml` Same-Origin Proxy | `VERIFIED` | Redirect `from = "/api/*"` to `https://api-staging.trufocus.photos/api/:splat` configured. |
| **CHK-NET-02** | Inject Pre-Build Environment Assertions | `VERIFIED` | Build script halts immediately if `crm.trufocus.photos` or production URLs are supplied. |
| **CHK-NET-03** | Configure Netlify Build Environment Vault | `PLANNED` | Set `VITE_API_BASE_URL=/api` in Netlify dashboard. Zero secrets in `VITE_*`. |
| **CHK-NET-04** | Execute Netlify Frontend Deployment | `PLANNED` | Build succeeds; `https://trufocus-crm-netlify.netlify.app/` serves static assets. |

---

## 5. POST-DEPLOYMENT SMOKE VALIDATION

| Check ID | Test Scenario | Classification | Pass Criteria |
| :--- | :--- | :---: | :--- |
| **SMK-01** | Staging Authentication & Session Issuance | `PLANNED` | Login as `staging.owner@trufocus.photos` succeeds; `HttpOnly` cookie set via proxy. |
| **SMK-02** | Session Persistence & Refresh Rotation | `PLANNED` | Refresh token successfully rotates without cross-origin browser blocking. |
| **SMK-03** | Work Order Lifecycle & Event Scheduling | `PLANNED` | Create new work order, assign staff member, view on calendar. |
| **SMK-04** | Financial Invoice & Ledger Integrity | `PLANNED` | Generate test invoice; verify double-entry journal balance. |
| **SMK-05** | Pre-signed R2 Asset Upload & Retrieval | `PLANNED` | Upload synthetic test image; download via pre-signed URL. |
| **SMK-06** | Razorpay Sandbox Checkout Flow | `PLANNED` | Checkout opens in test mode; deterministic webhook confirms test payment. |
| **SMK-07** | Notification Blackhole Verification | `PLANNED` | Trigger dispatch; confirm message intercepted by sandbox sink, zero real emails. |

---

## 6. FINAL GATE STATUS

All checklist items are strictly classified. Execution is paused awaiting human approval.

**CHECKLIST GATE STATUS:** `STAGING INFRASTRUCTURE PLAN = READY FOR HUMAN APPROVAL`
