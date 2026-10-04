# TRUFOCUS STUDIO ERP — STAGING INFRASTRUCTURE HUMAN APPROVAL GATE

**Document Reference:** TRUFOCUS-STAGING-GATE-2026-v1.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Target Staging API:** `https://api-staging.trufocus.photos`  
**Target Staging Database:** `trufocus_staging`  
**Target Staging Storage:** `trufocus-storage-staging`  
**Date:** 2026-10-03  
**Classification:** FORMAL GOVERNANCE & PRE-PROVISIONING AUTHORIZATION GATE  

---

## 1. PURPOSE & GOVERNANCE OBJECTIVE

This document serves as the formal human authorization gate required to permit the technical team to provision a completely isolated **STAGING ENVIRONMENT** for temporary frontend testing at:

**`https://trufocus-crm-netlify.netlify.app/`**

> [!IMPORTANT]
> **GOVERNANCE BOUNDARY NOTICE:**  
> This authorization is **STRICTLY FOR STAGING INFRASTRUCTURE PROVISIONING**.  
> It is **NOT** a production authorization, **NOT** a production deployment approval, and **NOT** an authorization to modify any production system, database, or domain.

---

## 2. CURRENT STATUS

* **Staging Infrastructure Plan:** `READY FOR HUMAN APPROVAL`  
* **Netlify Test Deployment:** `BLOCKED — STAGING INFRASTRUCTURE REQUIRED`  
* **Production Environment:** `DO NOT MODIFY — ZERO-TOUCH MANDATE ACTIVE`  

---

## 3. STAGING COMPONENTS TO BE PROVISIONED

The technical team is authorized to provision only the following isolated staging resources:

1. **Staging Fastify API Engine:**
   * **Endpoint:** `https://api-staging.trufocus.photos`
   * **Runtime:** Dedicated container/VM cluster with distinct staging environment variables and unique 256-bit secrets.
   * **Isolation:** Zero connection to production databases, caches, or storage.

2. **Staging PostgreSQL Database:**
   * **Database Name:** `trufocus_staging`
   * **Instance:** Independent staging database instance.
   * **Schema:** Exact parity with production migration master with `FORCE ROW LEVEL SECURITY` active across all 34 tables.

3. **Staging Redis Cache & Token Vault:**
   * **Instance / Namespace:** Dedicated staging Redis instance or isolated database index (`REDIS_DB_INDEX=1`) with mandatory key prefix `trufocus:staging:`.
   * **Isolation:** Zero shared memory, zero access to production session keys or refresh tokens.

4. **Staging Cloudflare R2 Object Storage:**
   * **Bucket Name:** `trufocus-storage-staging` (Namespace: `staging/tenants/{tenant_id}/...`)
   * **Security:** Mediated via pre-signed S3 URLs (TTL: 900 seconds) with MIME validation and SHA-256 integrity verification.

5. **Netlify Staging / Test Configuration:**
   * **Frontend URL:** `https://trufocus-crm-netlify.netlify.app/`
   * **API Proxy Pattern (Same-Origin Reverse Proxy):**
     ```toml
     [[redirects]]
       from = "/api/*"
       to = "https://api-staging.trufocus.photos/api/:splat"
       status = 200
       force = true
     ```

---

## 4. SECURITY REQUIREMENTS & CONTROLS

The following security controls are non-negotiable and must be enforced in the staging environment:

* **HttpOnly & Secure Cookies:** All session refresh tokens delivered exclusively via `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`.
* **Same-Origin Reverse Proxy Pattern:** Eliminates cross-origin cookie drops while preventing any weakening of cookie policies.
* **Token Rotation & Reuse Detection:** Cryptographic refresh-token rotation with instant session revocation upon reuse detection.
* **Zero LocalStorage Token Policy:** Absolute prohibition of access tokens, refresh tokens, passwords, or tenant credentials in `localStorage` or `sessionStorage`.
* **Row Level Security (FORCE RLS):** Enforced on all 34 PostgreSQL staging tables.
* **Tenant Isolation:** Cryptographic and query-level isolation binding queries strictly to `current_setting('app.current_tenant_id')`.
* **Financial Immutability:** Schema-level triggers barring updates or deletions of posted general ledger lines.
* **Security Audit Logging:** Active logging of all authentication events, role changes, and data mutations.
* **Synthetic Data Only:** Strict prohibition of real customer data.

---

## 5. PRODUCTION PROTECTION (ZERO-TOUCH MANDATE)

The technical team must guarantee that the following production components remain **100% UNTOUCHED, AIR-GAPPED, AND UNMODIFIED**:

* ❌ **Production PostgreSQL (`trufocus_prod`):** Untouched. Zero staging connections, zero schema changes.
* ❌ **Production Redis:** Untouched. Zero shared keys, zero token cross-talk.
* ❌ **Production R2 Storage (`trufocus-storage-prod`):** Untouched. Zero staging object uploads or deletions.
* ❌ **Production Fastify API (`api.trufocus.photos`):** Untouched. Zero configuration or routing changes.
* ❌ **Production Cloudflare Pages (`crm.trufocus.photos`):** Untouched. Zero deployment modifications.
* ❌ **Production DNS & Edge Routing:** Untouched. Zero modification to `crm.trufocus.photos` or root records.
* ❌ **Production Firestore / Legacy CRM:** Untouched. Phase 5A Guard blocks all mutations permanently.
* ❌ **Production Authentication:** Untouched. Production sessions remain completely isolated.
* ❌ **Production Razorpay Gateway:** Untouched. Live credentials barred from staging.
* ❌ **Production WhatsApp Business API:** Untouched. Live numbers barred from staging.
* ❌ **Production Email Dispatchers:** Untouched. Live client mailing lists barred from staging.
* ❌ **Production Customer Records:** Untouched. Zero data copying or mirroring.
* ❌ **Production Payment Records:** Untouched. Zero financial data copying.

---

## 6. DATA POLICY

* **100% Synthetic / Demo Data Only:** The staging database must be populated exclusively using deterministic synthetic fixtures (`scripts/seed_staging_data.sql`).
* **DO NOT** copy production customer records.
* **DO NOT** copy production payment records or invoices.
* **DO NOT** copy production authentication sessions or user credentials.
* **DO NOT** copy production refresh tokens or audit logs.

---

## 7. MULTI-TENANT ISOLATION TEST SUITE

The staging environment must include a multi-tenant test bed:
* **Tenant A:** `tenant_trufocus_staging_a` ("Alpha Studio")
* **Tenant B:** `tenant_trufocus_staging_b` ("Beta Studio")

Before user access is permitted, automated tests must verify:
1. **Read Isolation:** Tenant A queries cannot read Tenant B records.
2. **Write Isolation:** Tenant A queries cannot insert, update, or delete Tenant B records.
3. **Storage Isolation:** Tenant A pre-signed URLs cannot read or write objects in Tenant B's storage path.
4. **Financial Isolation:** Tenant A cannot inspect or affect Tenant B's invoices or ledger lines.
5. **Portal Isolation:** Customer portal tokens for Tenant B cannot be claimed or viewed by Tenant A sessions.

---

## 8. PAYMENT & NOTIFICATION SAFETY

* **Payments:** Razorpay must operate strictly in **Test/Sandbox Mode** (`rzp_test_...`) or deterministic mock mode. Live payment processing (`rzp_live_...`) is strictly prohibited.
* **Notifications:** WhatsApp, SMS, and email must be **disabled, sandboxed, or routed to a blackhole/mock sink** (e.g., Mailtrap / console logs). Real customer communication is strictly barred.

---

## 9. ROLLBACK & TEARDOWN RUNBOOK

The technical team must maintain an immediate, documented rollback procedure:
* **Teardown Command Sequence:**
  1. Remove Netlify test distribution (`trufocus-crm-netlify.netlify.app`).
  2. Withdraw DNS CNAME record for `api-staging.trufocus.photos`.
  3. Terminate staging API container cluster.
  4. Drop staging database: `DROP DATABASE trufocus_staging;`.
  5. Flush staging Redis keys (`SELECT 1; FLUSHDB;`).
  6. Delete staging R2 bucket `trufocus-storage-staging`.
* **Rollback Target Time:** Total teardown completed within **<15 minutes**.
* **Zero Production Impact:** Execution of staging rollback has **zero effect** on production operations.

---

## 10. AUTHORIZATION SCOPE

### Authorized Actions Under This Gate:
* ✅ Creation of isolated staging infrastructure (container / VM).
* ✅ Creation of staging PostgreSQL database (`trufocus_staging`).
* ✅ Creation of staging Redis instance / prefix.
* ✅ Creation of staging R2 object storage bucket (`trufocus-storage-staging`).
* ✅ Creation and configuration of staging API (`api-staging.trufocus.photos`).
* ✅ Configuration of Netlify test frontend (`https://trufocus-crm-netlify.netlify.app/`).
* ✅ Seeding of synthetic test data.
* ✅ Execution of staging security, RLS, and isolation tests.

### Strictly PROHIBITED Actions Under This Gate:
* ⛔ NO production database schema changes.
* ⛔ NO production data modifications or migrations.
* ⛔ NO production DNS or edge routing changes.
* ⛔ NO production application deployments or restarts.
* ⛔ NO copying of live customer or financial records.
* ⛔ NO activation of live payment gateways.
* ⛔ NO activation of live notification services.
* ⛔ NO deletion or alteration of legacy CRM or Firestore.
* ⛔ NO connecting staging components to production databases.

---

## 11. HUMAN APPROVAL SECTION

Dual human authorization is required. Both signatories must review the security boundaries and scope before approving staging provisioning.

```
================================================================================
                               SYSTEM LEAD
================================================================================

Name:
________________________________________________________________________________

Title:
________________________________________________________________________________

Decision:

[   ] APPROVE STAGING PROVISIONING

[   ] HOLD

Date:
________________________________________________________________________________

Time:
________________________________________________________________________________

Signature:
________________________________________________________________________________


================================================================================
                        BUSINESS MANAGING DIRECTOR
================================================================================

Name:
________________________________________________________________________________

Title:
________________________________________________________________________________

Decision:

[   ] APPROVE STAGING PROVISIONING

[   ] HOLD

Date:
________________________________________________________________________________

Time:
________________________________________________________________________________

Signature:
________________________________________________________________________________
```

---

## 12. FINAL GOVERNANCE STATUS

Pending the entry of formal human decisions and signatures above:

# **STAGING PROVISIONING = HOLD**

*(Awaiting physical entry of dual human signatures)*

---

## 13. IMPORTANT EXECUTION RULE

> [!CAUTION]
> **ABSOLUTE GOVERNANCE EXECUTION RULE:**  
> Even if this document is approved by signatories, **DO NOT PROVISION INFRASTRUCTURE INSIDE THIS COMMAND**.  
> This document serves as the authorization gate only.  
> Actual infrastructure provisioning requires a separate, explicit technical provisioning command after both human approvals are formally recorded.

---

## 14. FINAL SAFETY STATEMENT

Production must remain completely untouched while staging is provisioned and tested:
1. No production DNS changes are permitted.
2. No production database changes are permitted.
3. No production customer or payment data may be copied.
4. No live payment or notification system may be activated.
