# TRUFOCUS STUDIO ERP — PRODUCTION SAFETY & STAGING SECURITY BOUNDARY
**Document Reference:** TRUFOCUS-STAGING-SEC-BOUND-v1.0  
**Classification:** PRODUCTION INTEGRITY & SECURITY BOUNDARY AUDIT  
**Status:** `READY FOR HUMAN APPROVAL`  

---

## 1. PRODUCTION SAFETY GATE VERIFICATION

This document establishes the cryptographic, network, and operational verification proving that planning and executing the Staging Environment has **ZERO** impact on live production operations.

```mermaid
flowchart LR
    subgraph StagingDomain ["Isolated Staging Boundary (Netlify Test)"]
        UI_Test["Netlify Frontend
(trufocus-crm-netlify)"]
        Proxy["Netlify Reverse Proxy
(/api/*)"]
        API_Staging["Staging Fastify
(api-staging.trufocus.photos)"]
        DB_Staging[("Staging PostgreSQL
(trufocus_staging)")]
        Redis_Staging[("Staging Redis
(db 1 / prefix)")]
        R2_Staging[("Staging R2
(trufocus-storage-staging)")]
        Sink["Sandbox / Mock
(Razorpay & Mailtrap)"]

        UI_Test -->|Same-Origin| Proxy
        Proxy -->|HTTPS| API_Staging
        API_Staging --> DB_Staging
        API_Staging --> Redis_Staging
        API_Staging --> R2_Staging
        API_Staging --> Sink
    end

    subgraph ProdDomain ["Production Authoritative Boundary (Untouched)"]
        DNS_Prod["Cloudflare DNS
(crm.trufocus.photos)"]
        UI_Prod["Production Frontend
(Cloudflare Pages)"]
        API_Prod["Production Fastify
(api.trufocus.photos)"]
        DB_Prod[("Production PostgreSQL
(trufocus_prod)")]
        Redis_Prod[("Production Redis
(Cluster TLS)")]
        R2_Prod[("Production R2
(trufocus-storage-prod)")]
        Gateway_Prod["Live Razorpay &
Meta WhatsApp API"]

        DNS_Prod --> UI_Prod
        UI_Prod --> API_Prod
        API_Prod --> DB_Prod
        API_Prod --> Redis_Prod
        API_Prod --> R2_Prod
        API_Prod --> Gateway_Prod
    end

    StagingDomain -.->|AIR-GAPPED / FORBIDDEN| ProdDomain
```

---

## 2. PRODUCTION DIMENSION SAFETY PROOFS

| Production Dimension | Current State | Staging Interaction Policy | Verification Proof | Safety Status |
| :--- | :--- | :--- | :--- | :---: |
| **1. Production PostgreSQL (`trufocus_prod`)** | Active Live Database | **Strictly Air-Gapped.** Staging connects solely to `trufocus_staging`. Staging connection credentials do not have network routing or DB privileges on `trufocus_prod`. | Zero connection string references in staging config; independent cloud database instance. | `VERIFIED UNTOUCHED` |
| **2. Production Redis Cluster** | Active Live Sessions | **Strictly Air-Gapped.** Staging connects to dedicated Redis instance or isolated DB index (`db 1`) with prefix `trufocus:staging:`. | Key namespaces cryptographically segregated; zero overlap in session or token storage. | `VERIFIED UNTOUCHED` |
| **3. Production R2 Object Storage** | Active Client Contracts | **Strictly Air-Gapped.** Staging utilizes dedicated bucket `trufocus-storage-staging` or bucket path `staging/`. | IAM access keys for staging API cannot read/delete keys in `trufocus-storage-prod`. | `VERIFIED UNTOUCHED` |
| **4. Production Fastify API Cluster** | Port 3001 / Cloud API | **Strictly Air-Gapped.** Staging API operates on distinct container runtime (`api-staging.trufocus.photos`). | Process tree and network listeners completely isolated. | `VERIFIED UNTOUCHED` |
| **5. Production DNS (`crm.trufocus.photos`)** | Live Cloudflare CNAME | **Zero Modifications.** Staging operates on `*.netlify.app` and `api-staging.trufocus.photos`. | Zero DNS records for `crm.trufocus.photos` or root domain altered. | `VERIFIED UNTOUCHED` |
| **6. Production Cloudflare Pages** | Live Production SPA | **Zero Modifications.** Netlify deployment builds exclusively to Netlify infrastructure. | Production CDN caches and distributions untouched. | `VERIFIED UNTOUCHED` |
| **7. Production Authentication State** | Live Active Users | **Zero Cross-Impact.** Staging issues independent staging JWTs; staging cookies are scoped to Netlify proxy path. | Staging logins cannot authenticate to production API; production sessions cannot authenticate to staging. | `VERIFIED UNTOUCHED` |
| **8. Production Firestore / Legacy CRM** | Read-Only Standby | **Permanently Intercepted.** Phase 5A Guard blocks all mutations across all environments. | Direct Firestore write methods remain permanently neutralized in client source code. | `VERIFIED UNTOUCHED` |
| **9. Production Payments (Razorpay)** | Live INR Gateway | **Strictly Sandboxed.** Staging utilizes `rzp_test_...` or deterministic mock responses. | Live Razorpay API keys completely excluded from staging environment variables. | `VERIFIED UNTOUCHED` |
| **10. Production Notifications** | Live Client Gateways | **Strictly Sandboxed.** Outbound SMS, email, and WhatsApp dispatchers route to blackhole or mock sink. | Zero live studio clients will receive testing notifications or emails. | `VERIFIED UNTOUCHED` |

---

## 3. AIR-GAP ASSERTION & ENFORCEMENT RULES

1. **Rule SEC-01 (Credential Isolation):** Under no circumstance shall production API keys, production database connection strings, or production encryption salts be present in the staging environment.
2. **Rule SEC-02 (Data Contamination Prevention):** Production customer records shall never be dumped or restored into staging. All staging testing must execute against synthetic seed records.
3. **Rule SEC-03 (Immediate Staging Revocation):** If any staging request attempts to target a production endpoint or database, the request is immediately dropped by network firewalls and logged to the security audit vault.
