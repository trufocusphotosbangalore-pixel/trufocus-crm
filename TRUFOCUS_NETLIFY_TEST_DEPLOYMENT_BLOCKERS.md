# TRUFOCUS STUDIO ERP — NETLIFY TEST DEPLOYMENT BLOCKERS REGISTRY

**Document Reference:** TRUFOCUS-STAGING-BLOCKERS-v1.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Audit & Review Date:** 2026-10-03  
**Status:** COMPLETE  

---

## 1. BLOCKER EVALUATION MATRIX

| # | Blocker Item | Category | Status | Remediation Dependency / Required Action |
| :--- | :--- | :--- | :---: | :--- |
| **BLK-01** | **Dynamic `VITE_API_BASE_URL` in Frontend Client** | Frontend Configuration | `RESOLVED` | Architecture design defined in Environment Plan. Client code will accept `VITE_API_BASE_URL` with a strict build assertion guard to prevent unconfigured deployments. |
| **BLK-02** | **Staging Authoritative API Hostname (`api-staging.trufocus.photos`)** | Cloud Infrastructure | `REQUIRES STAGING INFRASTRUCTURE` | Staging API does not currently exist. A dedicated Fastify server instance and DNS record (`api-staging.trufocus.photos`) must be provisioned. Routing test traffic to production is prohibited. |
| **BLK-03** | **Isolated Staging PostgreSQL Database (`trufocus_staging`)** | Database Infrastructure | `REQUIRES STAGING INFRASTRUCTURE` | Staging database does not exist. Connecting an experimental Netlify frontend directly to the production financial database (`trufocus_prod`) is prohibited. |
| **BLK-04** | **Dedicated Staging Redis Cache & Token Vault** | Middleware Infrastructure | `REQUIRES STAGING INFRASTRUCTURE` | Staging Redis index/instance required to prevent test session tokens and rate limits from colliding with or invalidating live production sessions. |
| **BLK-05** | **Isolated Staging Cloudflare R2 Storage Bucket** | Object Storage | `REQUIRES STAGING INFRASTRUCTURE` | Staging bucket (`trufocus-storage-staging`) or strict prefix required to safeguard live production photographs, client proofs, and signed contracts. |
| **BLK-06** | **Fastify Backend CORS Clearance for Netlify Origin** | API Security | `REQUIRES STAGING INFRASTRUCTURE` | Production CORS correctly forbids external test origins. Staging Fastify instance must be deployed with `https://trufocus-crm-netlify.netlify.app` in `allowedOrigins`. |
| **BLK-07** | **Cross-Site Authentication Cookie Incompatibility** | Security Architecture | `RESOLVED` | Architecture resolved via Option C: Netlify reverse proxy rewrite (`/api/* -> api-staging.trufocus.photos`). Eliminates browser third-party cookie blocking while preserving `SameSite=Strict` and zero-localStorage security. |
| **BLK-08** | **Netlify SPA Fallback & Test CSP Configuration** | Netlify Configuration | `RESOLVED` | `netlify.toml` template prepared with `/* -> /index.html` fallback, `/api/*` reverse proxy, and hardened CSP (`connect-src 'self' https://api-staging.trufocus.photos`). |
| **BLK-09** | **Razorpay Sandbox Credentials** | Payment Integration | `RESOLVED` | Test mode specification established. Staging environment will load sandbox keys only (`rzp_test_...`). Live keys strictly barred from test builds. |
| **BLK-10** | **Customer Notification Gateway Sandboxing** | Notification Integration | `RESOLVED` | Invariant established: Email and WhatsApp channels will route to mock/blackhole sinks. Zero outbound messages to real studio clients. |
| **BLK-11** | **Formal Change Authorization for Staging Infrastructure** | Governance & Operations | `REQUIRES HUMAN APPROVAL` | Provisioning new cloud resources (staging VM/container, DNS records, staging Postgres, staging Redis) requires a formal Change Ticket and human approval under Production Operations Policy. |

---

## 2. BLOCKER SUMMARY & BREAKDOWN

* **Total Audit Items:** 11
* **Resolved (Architecturally & Config-Ready):** 5 items (`BLK-01`, `BLK-07`, `BLK-08`, `BLK-09`, `BLK-10`)
* **Requires Staging Infrastructure:** 5 items (`BLK-02`, `BLK-03`, `BLK-04`, `BLK-05`, `BLK-06`)
* **Requires Human Approval:** 1 item (`BLK-11`)
* **Critical Path Blockers:** Staging API (`api-staging.trufocus.photos`), Staging PostgreSQL (`trufocus_staging`), and Staging Redis do not exist.

---

## 3. FINAL DECISION

In strict accordance with the Trufocus Production Operations Policy and zero-production-risk rules:

# **NETLIFY TEST DEPLOYMENT: BLOCKED — STAGING INFRASTRUCTURE REQUIRED**

### Recommended Next Actions (Once Staging Cloud Resources are Approved):
1. **Submit Change Request:** File a standard Change Control Ticket for provisioning non-production staging infrastructure.
2. **Provision Staging Services:** Stand up `api-staging.trufocus.photos`, `trufocus_staging` PostgreSQL, and staging Redis.
3. **Execute Controlled Netlify Build:** Link `https://trufocus-crm-netlify.netlify.app/` with the prepared staging configuration.
