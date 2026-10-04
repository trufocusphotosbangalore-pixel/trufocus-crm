# TRUFOCUS STUDIO ERP — ARCHITECTURE REVIEW & SPECIFICATION CORRECTIONS (V2)
**Document Reference:** TRUFOCUS-REVIEW-V2-2026-10-02  
**Version:** 2.1.0 (Production Master)  
**Status:** REVISED SPECIFICATION COMPLETE — AWAITING IMPLEMENTATION APPROVAL  
**Review Body:** Lead Architect, Security Engineer, Database Lead, QA & DevOps Engineering  

---

## 1. SUMMARY OF WHAT CHANGED & WHY

Following comprehensive peer review of the Initial Target Architecture, six critical corrections were integrated into the architecture specification:

| Area | What Changed in V2 | Rationale & Justification |
| :--- | :--- | :--- |
| **1. Multi-Tenant Security & Identity** | Established explicit 6-tier hierarchy (`Platform Super Admin`, `Tenant Owner`, `Tenant Admin`, `Tenant Manager`, `Tenant Staff`, `Customer Portal User`). Mandated zero-trust for frontend tenant IDs; context derived strictly from verified session. | Eliminates cross-tenant privilege escalation and stops attackers from accessing foreign tenant data via parameter tampering. |
| **2. Database Roles & RLS Enforcement** | Defined separate Postgres roles (`app_authenticator`, `app_user`, `app_service_role`). Bound regular user requests strictly to `app_user` with engine-level RLS, restricting `service_role` exclusively to background migrations. | Prevents application server bugs from inadvertently bypassing tenant isolation. |
| **3. Legacy LocalStorage Migration Tool** | Replaced server-only migration assumption with an end-to-end Client-Side Migration Tool (`TRUFOCUS_LEGACY_MIGRATION_ARCHITECTURE.md`) that packages browser LocalStorage records with checksums, uploads them securely, and verifies financial parity. | The backend cannot directly reach into client browsers; historical Direct Billing invoices and Base64 contracts trapped on staff laptops must be safely extracted without data loss. |
| **4. Secret Revocation Protocol** | Standardized a mandatory 7-Step Lifecycle: **DISCOVER -> REVOKE -> ROTATE -> UPDATE STORE -> REMOVE FROM SRC -> SCAN REPO -> VERIFY BUNDLE**. Explicitly mandated revoking credentials at upstream providers (GitHub PAT at GitHub settings). | Removing secrets from local files or git history alone leaves credentials live and active for attackers to exploit. |
| **5. Razorpay Webhook Idempotency** | Added `payment_webhook_events` registry with `gateway_event_id UNIQUE` constraints and atomic database transactions. Added duplicate webhook test suites. | Prevents double-charging, double-receipt issuance, and corrupting the ledger when gateways dispatch duplicate retry webhooks. |
| **6. Realtime Architecture & Financial Immutability** | Clarified PostgreSQL as sole truth; Realtime is strictly an invalidation signal triggering API refetches. Implemented database triggers forbidding `UPDATE`/`DELETE` on `ledger_entries` and `payments`. | Eliminates stale client caches and guarantees immutable, audit-compliant financial accounting. |
| **7. Future SaaS-Readiness** | Added platform entities: `platform_users`, `subscription_plans`, `subscriptions`, and `organization_settings`. | Allows future multi-studio SaaS subscription monetization without requiring architectural or relational redesign. |

---

## 2. UNRESOLVED ARCHITECTURAL DECISIONS

1. **Object Storage Provider Selection (Cloudflare R2 vs AWS S3)**:
   - *Cloudflare R2*: Zero egress fees, native S3 API compatibility, direct integration with Cloudflare CDN edge.
   - *AWS S3*: Industry standard, but high egress charges when clients download multi-gigabyte wedding video galleries.
   - *Recommendation*: Standardize on **Cloudflare R2** with presigned S3 URLs to ensure zero egress bandwidth bills for high-res studio deliverables.
2. **Background Queue Broker (Redis + BullMQ vs PostgreSQL PG-Boss / Graphile Worker)**:
   - *Redis + BullMQ*: High throughput, in-memory speed, native rate-limiting. Requires running a Redis instance.
   - *PG-Boss (PostgreSQL-backed)*: Zero extra infrastructure; runs directly inside Supabase/PostgreSQL.
   - *Recommendation*: Start Phase 2 with **PG-Boss** inside PostgreSQL to eliminate Redis operational overhead; transition to BullMQ if webhook volume exceeds 5,000/min.

---

## 3. CORE ARCHITECTURAL ASSUMPTIONS

### 3.1 Security Assumptions
- The upstream GitHub repository owner has administrative privileges to revoke the exposed GitHub Personal Access Token in GitHub Developer Settings.
- Production hosting environment allows setting true `HttpOnly`, `Secure`, `SameSite=Strict` cookies on custom studio domains.
- No production database credentials or service-role keys are ever committed to version control or included in frontend client bundles.

### 3.2 Migration Assumptions
- Staff members who generated Direct Billing invoices locally still possess their browser data intact and will execute the Legacy Migration Tool upon initial prompt.
- Firestore database `main` documents remain in read-only preservation mode during Phase 3 migration.
- Offline JSON backups will be exported to disk before any client-side cache purge occurs.

### 3.3 Multi-Tenant Assumptions
- Studios operate under independent business entities with distinct GST numbers, branding, and customer relationships.
- Cross-tenant collaboration is handled strictly by granting a single user account distinct membership records in multiple tenant organizations.

### 3.4 SaaS-Readiness Assumptions
- Platform monetization will utilize tiered subscription plans (e.g. Starter, Professional, Studio Enterprise) with quotas enforced on storage bytes and active staff seats.
- Subscription billing integration will be plugged into the existing `subscriptions` and `subscription_plans` tables in Phase 6.

---

## 4. PRODUCTION RISK SUMMARY & RESIDUAL HAZARDS

| Hazard ID | Area | Residual Risk Level | Required Operational Safeguard |
| :--- | :--- | :---: | :--- |
| **HAZ-01** | Exposed PAT in Git History | **HIGH (Until Revoked)** | Must be revoked at **GitHub.com** immediately in Step 1 of Phase 1. |
| **HAZ-02** | Browser Cache Purge Before Migration | **MEDIUM** | Staff must be instructed NOT to clear browser history until the Migration Tool confirms `BALANCED_VERIFIED`. |
| **HAZ-03** | Monolithic Document Array Growth | **MEDIUM** | Firestore must be set to read-only during migration to prevent mid-flight array collisions. |
| **HAZ-04** | Webhook Delivery Retries | **LOW** | Fully mitigated by database-level `gateway_event_id UNIQUE` constraint in `payment_webhook_events`. |

---

## 5. DOCUMENTATION INVENTORY (V2 REVISED)

1. `TRUFOCUS_TARGET_ARCHITECTURE.md` (v2.1.0) — Target Architecture, Zero-Trust Model, Realtime, Razorpay Idempotency, Packages.
2. `TRUFOCUS_DATABASE_ARCHITECTURE.md` (v2.1.0) — Complete PostgreSQL DDL, Roles, SaaS Entities, RLS Policies & Immutability Triggers.
3. `TRUFOCUS_MULTI_TENANT_ARCHITECTURE.md` (v2.1.0) — Multi-Tenant Hierarchy, 6 Identity Tiers, 4-Layer Isolation & Cross-Tenant Test Suite.
4. `TRUFOCUS_LEGACY_MIGRATION_ARCHITECTURE.md` (v2.0.0) — Dedicated Client-Side Extraction, Reconciliation & Zero-Data-Loss Pipeline.
5. `TRUFOCUS_IMPLEMENTATION_ROADMAP.md` (v2.1.0) — Phased Execution, 7-Step Secret Lifecycle, Test Gates & Environment Setup.
6. `TRUFOCUS_RISK_REGISTER.md` (v2.1.0) — Comprehensive Risk Inventory, Probability/Impact Scores & Incident Response Protocols.
7. `TRUFOCUS_ARCHITECTURE_REVIEW_V2.md` (v2.1.0) — Architecture Review, Corrections, Assumptions & Decision Log (This Document).

---

### ARCHITECTURAL GOVERNANCE STATUS
**ARCHITECTURE REVIEW V2 COMPLETE — AWAITING IMPLEMENTATION APPROVAL**
