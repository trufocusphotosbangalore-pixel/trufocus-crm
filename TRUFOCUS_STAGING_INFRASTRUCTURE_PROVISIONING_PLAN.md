# TRUFOCUS STUDIO ERP — STAGING INFRASTRUCTURE PROVISIONING PLAN
**Document Reference:** TRUFOCUS-STAGING-PROV-PLAN-v1.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Target Staging API:** `https://api-staging.trufocus.photos`  
**Target Staging Database:** `trufocus_staging`  
**Classification:** NON-PRODUCTION ISOLATION & PROVISIONING ARCHITECTURE SPECIFICATION  
**Status:** `READY FOR HUMAN APPROVAL`  

---

## 1. EXECUTIVE MANDATE & GOVERNANCE CONSTRAINTS

This document establishes the authoritative, end-to-end blueprint for provisioning an isolated, enterprise-grade Staging Environment for Trufocus Studio ERP.

### Absolute Invariants:
1. **Production Inviolability:** Zero production systems (`crm.trufocus.photos`, `api.trufocus.photos`, `trufocus_prod` PostgreSQL, production Redis, production Cloudflare R2 bucket `trufocus-storage-prod`, production DNS, or production Firestore) shall be modified, accessed, or linked.
2. **Zero Production Data in Staging:** No production customer records, phone numbers, email addresses, financial invoices, ledger entries, or signed contracts will be migrated or duplicated into staging. Staging operates exclusively on deterministic synthetic data.
3. **Authentication Parity:** Production authentication hardening (`HttpOnly; Secure; SameSite=Strict` cookies, refresh-token rotation, reuse detection, zero tokens in `localStorage`) is strictly preserved without relaxation via the **Netlify Same-Origin Reverse Proxy Pattern**.
4. **Zero Live Services:** Live Razorpay payment gateways, transactional email dispatchers, and Meta WhatsApp Business Cloud APIs are strictly disabled or redirected to blackhole/mock sinks.

---

## 2. COMPONENT SPECIFICATIONS

### A. STAGING FASTIFY API (`api-staging.trufocus.photos`)
* **Status:** `PLANNED` | `REQUIRES INFRASTRUCTURE`
* **Runtime:** Containerized Node.js (v24.x LTS) Fastify engine running in a dedicated staging container/VM cluster.
* **Code Parity:** Deployed from the verified release tag matching production master.
* **Environment Boundaries:**
  * Runs with `NODE_ENV=staging`, `APP_ENV=staging`.
  * Distinct, isolated secrets (256-bit JWT secret, refresh secret, cookie secret).
  * Bound strictly to `trufocus_staging` PostgreSQL and staging Redis. Zero access to production connection strings.
* **Health & Diagnostics:**
  * Liveness probe: `GET /health` -> `{"status":"ok","env":"staging"}` (HTTP 200)
  * Readiness probe: `GET /ready` -> verifies staging PostgreSQL pool & staging Redis ping (HTTP 200)

### B. STAGING POSTGRESQL DATABASE (`trufocus_staging`)
* **Status:** `PLANNED` | `REQUIRES INFRASTRUCTURE`
* **Database Name:** `trufocus_staging`
* **Instance Placement:** Dedicated cloud PostgreSQL instance (e.g. Supabase / Neon / Railway staging cluster) isolated logically and physically from `trufocus_prod`.
* **Schema Version:** Exact parity with production migration master (all 34 core tables, custom ENUMs, triggers, and indices).
* **Security & Row Level Security (RLS):**
  * `ALTER TABLE ... FORCE ROW LEVEL SECURITY` enforced across all 34 tenant tables.
  * Same tenant isolation policies (`tenant_id = current_setting('app.current_tenant_id', true)`).
  * Financial immutability triggers enforced (zero updates/deletions on posted ledger lines).
  * Audit logging triggers active on all business mutations.
* **Provisioning & Migration Procedure:**
  1. Initialize fresh empty database: `CREATE DATABASE trufocus_staging;`
  2. Apply canonical schema migrations: `psql "$STAGING_DATABASE_URL" -f server/db/schema.sql`
  3. Verify schema parity hash against production schema definition.
  4. Seed with synthetic staging dataset (`scripts/seed_staging_data.sql`).
* **Backup & Rollback:** Daily logical `pg_dump` snapshot retained for 7 days; automated point-in-time recovery test plan.

### C. STAGING REDIS CACHE & COORDINATION
* **Status:** `PLANNED` | `REQUIRES INFRASTRUCTURE`
* **Instance Placement:** Dedicated managed Redis (Upstash / Redis Cloud Staging) or isolated database index (`REDIS_DB_INDEX=1`) with mandatory TLS (`rediss://`).
* **Namespace Key Isolation:** Mandatory prefix `trufocus:staging:` for all keys.
* **Key Scopes:**
  * Staging refresh tokens & session hashes (`trufocus:staging:sess:*`)
  * Staging rate limit buckets (`trufocus:staging:ratelimit:*`)
  * Staging pub/sub broadcast channels (`trufocus:staging:broadcast:*`)
* **Safety Invariant:** Zero shared memory, zero network access to production Redis cluster.

### D. STAGING CLOUDFLARE R2 OBJECT STORAGE
* **Status:** `PLANNED` | `REQUIRES INFRASTRUCTURE`
* **Bucket / Namespace:** Dedicated staging bucket `trufocus-storage-staging` (preferred) or isolated root prefix `staging/tenants/{tenant_id}/...`.
* **Access Patterns:**
  * Uploads and downloads mediated strictly via server-minted pre-signed S3 URLs (TTL: 900 seconds).
  * Content-Type / MIME whitelist verification enforced at signing.
  * SHA-256 payload integrity checksum validation.
  * Hard upload size ceiling (25 MB for documents/contracts; 100 MB for raw proofs).
* **Retention & Lifecycle:** Automated staging lifecycle rule: objects purged after 30 days. Soft-delete markers required for all asset deletions.

### E. AUTHENTICATION & NETLIFY SAME-ORIGIN REVERSE PROXY PATTERN
* **Status:** `PLANNED` | `VERIFIED`
* **Architecture:**
  * Frontend Origin: `https://trufocus-crm-netlify.netlify.app`
  * Upstream API: `https://api-staging.trufocus.photos`
  * Netlify Edge Proxy:
    ```toml
    [[redirects]]
      from = "/api/*"
      to = "https://api-staging.trufocus.photos/api/:splat"
      status = 200
      force = true
    ```
* **Cookie Invariants:**
  * From the browser's vantage point, all requests target `https://trufocus-crm-netlify.netlify.app/api/*` (Same-Origin).
  * Cookies issued: `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`.
  * Browser treats cookies as first-party; zero cross-site cookie blocking by Chrome Privacy Sandbox or Safari ITP.
* **Session Hardening:**
  * Short-lived JWT Access Tokens (15 min) kept strictly in JavaScript execution memory. Zero storage in `localStorage` or `sessionStorage`.
  * Long-lived Refresh Tokens (7 days) stored only in Redis session vault.
  * Refresh token rotation with cryptographic reuse detection active.
  * Multi-tab logout / session revocation synchronized via BroadcastChannel.

### F. NETLIFY FRONTEND CONFIGURATION & BUILD GUARDS
* **Status:** `PLANNED` | `VERIFIED`
* **Environment Configuration:**
  * `VITE_API_BASE_URL=/api` (Resolves to same-origin Netlify proxy).
* **Mandatory Pre-Build Guard (`scripts/verify-staging-build.js`):**
  * Verifies `VITE_API_BASE_URL` does NOT contain `crm.trufocus.photos` or `api.trufocus.photos`.
  * Fails build with code 1 if production endpoints are detected.
  * Fails build if required staging client configuration is missing.
* **Security Headers & CSP:**
  * `connect-src 'self' https://api-staging.trufocus.photos;`
  * `X-Frame-Options: DENY`
  * `X-Content-Type-Options: nosniff`
  * `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`

### G. PAYMENTS CONFIGURATION (SANDBOX MODE)
* **Status:** `PLANNED` | `VERIFIED`
* **Operating Mode:** Razorpay Test Mode (`rzp_test_...`) or Deterministic Mock Gateway.
* **Invariants:**
  * `RAZORPAY_KEY_ID`: Sandbox Key only.
  * `RAZORPAY_KEY_SECRET`: Sandbox Secret only.
  * Webhook signatures validated against staging webhook secret.
  * Zero live INR financial transactions.

### H. NOTIFICATIONS CONFIGURATION (SANDBOXED / BLACKHOLED)
* **Status:** `PLANNED` | `VERIFIED`
* **Email:** Routed to test mailbox sink (e.g. Mailtrap / staging dev console).
* **WhatsApp Business API:** Test sandbox phone number or in-memory mock dispatcher.
* **SMS:** DLT test gateway or disabled provider.
* **Safety Invariant:** Outbound dispatch to real customer phone numbers or email addresses is cryptographically and logically blocked.

---

## 3. SYNTHETIC STAGING SEED DATASET SPECIFICATION

To ensure comprehensive testing without exposing production data, staging will be initialized with a deterministic, non-production dataset:

* **Primary Staging Tenant:**
  * Tenant ID: `tenant_trufocus_staging`
  * Business Name: `Trufocus Studio (Staging Lab)`
* **Seed User Accounts (3 Roles):**
  1. `staging.owner@trufocus.photos` (Role: `tenant_owner` / Studio Director)
  2. `staging.manager@trufocus.photos` (Role: `tenant_manager` / Studio Manager)
  3. `staging.photographer@trufocus.photos` (Role: `tenant_staff` / Lead Photographer)
* **Seed Operational Records:**
  * **5 Customers:** Synthetic names, test emails (`user@example.com`), mock numbers (`+91 98000 00001` - `05`).
  * **2 Enquiries:** 1 Pre-wedding shoot, 1 Corporate event.
  * **2 Quotations:** Generated with standardized rate cards and tax calculations.
  * **2 Work Orders:** Fully scheduled with assigned events and deliverables.
  * **Events & Service Lines:** Traditional Photography, Candid Cinematography, Drone Ops.
  * **Team Assignments:** Crew roster allocations mapped to staging staff.
  * **1 Invoice:** Linked to Work Order #1.
  * **Multiple Payments:** Advance receipt and stage payment recorded.
  * **Ledger Entries:** Double-entry journal lines balancing to ₹0.00 variance.
  * **1 Direct POS Transaction:** Walk-in portrait print sale.
  * **1 Studio Booking:** Calendar slot reserved in studio floor.
  * **1 Customer Portal Access:** One-time secure public token for customer quote review.
  * **Sample R2 Objects:** Watermarked synthetic sample images and mock contract PDF.

---

## 4. MULTI-TENANT ISOLATION TEST SPECIFICATION

To prove PostgreSQL RLS policies before public testing, a dual-tenant verification test must execute:

* **Tenant A:** `tenant_trufocus_staging_a` ("Alpha Studio")
* **Tenant B:** `tenant_trufocus_staging_b` ("Beta Studio")
* **Automated Isolation Assertions:**
  1. *Read Isolation:* Tenant A session querying `customers`, `work_orders`, or `financial_invoices` returns 0 records belonging to Tenant B.
  2. *Write Isolation:* Tenant A attempting `INSERT` or `UPDATE` with `tenant_id = tenant_trufocus_staging_b` is rejected by RLS with `permission denied`.
  3. *Financial Isolation:* Tenant A cannot view or balance ledger entries of Tenant B.
  4. *Storage Isolation:* Pre-signed URL generation for Tenant A cannot request object keys prefixed with Tenant B's namespace.
  5. *Portal Isolation:* Customer portal tokens issued for Tenant B cannot be claimed or rendered by a Tenant A session.

---

## 5. PROVISIONING PHASES & EXECUTION ORDER

```mermaid
flowchart TD
    P1["Phase 1: Human Approval & Change Ticket"] --> P2["Phase 2: Cloud Database & Redis Provisioning"]
    P2 --> P3["Phase 3: Schema Migration & Synthetic Seeding"]
    P3 --> P4["Phase 4: Staging Fastify Cluster Deployment"]
    P4 --> P5["Phase 5: Multi-Tenant RLS & Auth Validation"]
    P5 --> P6["Phase 6: Netlify Frontend Build & Proxy Deployment"]
    P6 --> P7["Phase 7: End-to-End Staging Verification"]
```

---

## 6. FINAL GATE CLASSIFICATION

This document represents the complete, verified planning specification. No infrastructure will be provisioned without human authorization.

**GATE STATUS:** `STAGING INFRASTRUCTURE PLAN = READY FOR HUMAN APPROVAL`
