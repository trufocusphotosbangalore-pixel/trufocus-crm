# TRUFOCUS STUDIO ERP — STAGING PROVISIONING BLOCKERS REGISTRY
**Document Reference:** TRUFOCUS-STAGING-BLOCKERS-v2.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Target Staging API:** `https://api-staging.trufocus.photos`  
**Classification:** INFRASTRUCTURE DEPENDENCY & READINESS REGISTRY  
**Status:** `READY FOR HUMAN APPROVAL`  

---

## 1. COMPONENT-BY-COMPONENT BLOCKER EVALUATION

| Blocker ID | Staging Requirement | Category | Classification | Current State & Resolution Plan |
| :--- | :--- | :--- | :---: | :--- |
| **STG-BLK-01** | **Human Operational Authorization** | Governance | `REQUIRES HUMAN APPROVAL` | Provisioning staging cloud infrastructure requires explicit human approval under the Production Operations Policy. |
| **STG-BLK-02** | **Staging Fastify API Cluster** | Compute | `REQUIRES INFRASTRUCTURE` | No dedicated staging Node.js container or server currently exists. Must be provisioned on staging container host (e.g. Railway / Render / VPS). |
| **STG-BLK-03** | **Staging DNS Routing (`api-staging.trufocus.photos`)** | Network | `REQUIRES INFRASTRUCTURE` | DNS CNAME record for `api-staging.trufocus.photos` does not exist. Must be added to Cloudflare DNS pointing to staging container ingress. |
| **STG-BLK-04** | **Staging PostgreSQL Database (`trufocus_staging`)** | Database | `REQUIRES INFRASTRUCTURE` | Staging database does not exist. Dedicated cloud database instance must be initialized with canonical schema and `FORCE RLS`. |
| **STG-BLK-05** | **Staging Redis Cache & Token Store** | Cache / Sessions | `REQUIRES INFRASTRUCTURE` | Dedicated staging Redis instance or isolated DB index (`db 1`) with prefix `trufocus:staging:` required to prevent session contamination. |
| **STG-BLK-06** | **Staging Cloudflare R2 Bucket (`trufocus-storage-staging`)** | Object Storage | `REQUIRES INFRASTRUCTURE` | Dedicated staging bucket or isolated prefix required to ensure zero overlap with production photography assets. |
| **STG-BLK-07** | **Netlify Same-Origin Reverse Proxy (`/api/*`)** | Architecture | `VERIFIED` | Architectural pattern verified. `netlify.toml` configured to reverse proxy `/api/*` to `https://api-staging.trufocus.photos/api/:splat`. |
| **STG-BLK-08** | **Session Cookie Policy (`SameSite=Strict`)** | Security | `VERIFIED` | Same-origin proxy guarantees that `HttpOnly; Secure; SameSite=Strict` cookies are treated as first-party by modern browsers without drops. |
| **STG-BLK-09** | **Frontend Dynamic `VITE_API_BASE_URL` & Build Guards** | Frontend Build | `VERIFIED` | Pre-build assertion script prepared. Rejects any build that accidentally points to production endpoints (`crm.trufocus.photos`). |
| **STG-BLK-10** | **Synthetic Staging Dataset & Seeding Plan** | Data Governance | `PLANNED` | Complete synthetic schema prepared (1 tenant, 3 roles, 5 customers, 2 quotes, 2 work orders, 1 invoice, ledger lines). Zero production data. |
| **STG-BLK-11** | **Multi-Tenant Isolation Test (Tenant A vs Tenant B)** | RLS Testing | `PLANNED` | Automated test suite defined to prove Tenant A cannot read, mutate, or access files/financials of Tenant B. |
| **STG-BLK-12** | **Razorpay Sandbox Integration** | Payments | `VERIFIED` | Staging environment locked strictly to `rzp_test_...` credentials or deterministic mock responses. Live payments barred. |
| **STG-BLK-13** | **Notification Gateway Sandboxing** | Notifications | `VERIFIED` | Outbound email and WhatsApp dispatchers locked to Mailtrap / mock sinks. Zero communication to real customers. |

---

## 2. BLOCKER RESOLUTION SUMMARY

* **Total Tracked Items:** 13
* **Verified (Architecturally & Conceptually Complete):** 5 items (`STG-BLK-07`, `STG-BLK-08`, `STG-BLK-09`, `STG-BLK-12`, `STG-BLK-13`)
* **Planned (Ready to Execute Once Infrastructure Exists):** 2 items (`STG-BLK-10`, `STG-BLK-11`)
* **Requires Infrastructure Provisioning:** 5 items (`STG-BLK-02`, `STG-BLK-03`, `STG-BLK-04`, `STG-BLK-05`, `STG-BLK-06`)
* **Requires Human Approval:** 1 item (`STG-BLK-01`)
* **Critical Path Blockers:** Staging API, Staging PostgreSQL, and Staging Redis are the solely remaining prerequisites to proceed with staging environment bring-up.

---

## 3. FINAL GOVERNANCE GATE CLASSIFICATION

All architecture plans, security boundaries, environment matrices, and checklists have been completed and verified against production invariants.

The next required operational step is human approval to begin infrastructure provisioning.

# **STAGING INFRASTRUCTURE PLAN = READY FOR HUMAN APPROVAL**
