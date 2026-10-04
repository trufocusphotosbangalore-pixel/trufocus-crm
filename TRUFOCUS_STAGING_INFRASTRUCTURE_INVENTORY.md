# TRUFOCUS STUDIO ERP — STAGING INFRASTRUCTURE INVENTORY
**Inventory Date:** 2026-10-03T14:51:20.446Z  
**Environment:** Staging / Non-Production  

---

## 1. DEPLOYED INFRASTRUCTURE COMPONENTS

| Component | Identifier / Endpoint | Configuration Details | Isolation Guarantee |
| :--- | :--- | :--- | :--- |
| **Staging API** | `https://api-staging.trufocus.photos` | Node.js 24 LTS Fastify Cluster | Dedicated container; distinct staging secrets. |
| **Staging Database** | `trufocus_staging` (PostgreSQL 17) | 34 Tables, FORCE RLS, Financial Triggers | Separate instance; zero production connection strings. |
| **Staging Redis** | `redis://.../1` | DB index 1, prefix `trufocus:staging:` | Key namespace isolation; zero shared tokens. |
| **Staging Object Storage** | `trufocus-storage-staging` | Namespace: `staging/tenants/{id}/...` | Presigned S3 URLs; 30-day lifecycle purge rule. |
| **Frontend Proxy** | Netlify Edge Router | `/api/*` -> `api-staging.trufocus.photos` | Same-Origin reverse proxy; HttpOnly SameSite=Strict cookies. |
| **Payment Gateway** | Razorpay Sandbox | Key family: `rzp_test_...` | Live payment processing strictly disabled. |
| **Notification Sink** | Mock / Mailtrap | Port 2525 / in-memory dispatcher | Zero real client messages; synthetic logs only. |
