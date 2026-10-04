# TRUFOCUS STUDIO ERP — 3-TIER ENVIRONMENT MATRIX
**Document Reference:** TRUFOCUS-ENV-MATRIX-v1.0  
**Classification:** ENVIRONMENT TOPOLOGY & CONFIGURATION SPECIFICATION  
**Status:** `READY FOR HUMAN APPROVAL`  

---

## 1. AUTHORITATIVE ENVIRONMENT CONFIGURATION MATRIX

| Dimension | DEVELOPMENT (Local) | STAGING / NETLIFY TEST | PRODUCTION (Live) |
| :--- | :--- | :--- | :--- |
| **Lifecycle Purpose** | Local development, rapid feature prototyping, unit tests | Controlled integration testing, UI verification, smoke testing | Live photography studio operations, customer portal, billing |
| **Frontend URL** | `http://localhost:5173` | `https://trufocus-crm-netlify.netlify.app` | `https://crm.trufocus.photos` |
| **API Base URL** | `http://localhost:3001` (or Vite proxy `/api`) | `https://api-staging.trufocus.photos` (via Netlify proxy `/api`) | `https://api.trufocus.photos` (or CDN edge `/api`) |
| **Frontend Hosting** | Local Vite Dev Server (`vite`) | Netlify Static Edge (`publish = "dist"`) | Cloudflare Pages / CDN Distribution |
| **API Hosting Target** | Local Node.js Process (`node server/index.js`) | Dedicated Staging Fastify Cluster (Container / VM) | Production High-Availability Fastify Cluster |
| **PostgreSQL Database** | `trufocus_dev` (Local PostgreSQL) | `trufocus_staging` (Isolated Cloud Staging DB) | `trufocus_prod` (Managed Production DB with High Availability) |
| **PostgreSQL Schema State** | Current development migration branch | Canonical Production Master Schema | Canonical Production Master Schema |
| **Row Level Security (RLS)** | Enabled (`FORCE RLS`) | Enabled (`FORCE RLS` across all 34 tables) | Enabled (`FORCE RLS` across all 34 tables) |
| **Database Data Nature** | Developer mock fixtures / ephemeral records | 100% Synthetic Deterministic Test Dataset | Authoritative Live Business & Financial Data |
| **Redis Cache & Coordination** | Local Redis (`127.0.0.1:6379`, DB `0`) | Dedicated Staging Redis (TLS, DB `1`, prefix `trufocus:staging:`) | Production Redis Cluster (TLS, DB `0`, prefix `trufocus:prod:`) |
| **Cloudflare R2 Storage** | Local filesystem emulator / Mock S3 | `trufocus-storage-staging` (prefix `staging/`) | `trufocus-storage-prod` (Authoritative buckets) |
| **Authentication Flow** | In-Memory JWT + HttpOnly Cookie (`Secure=false`) | In-Memory JWT + HttpOnly Same-Origin Proxy (`Secure=true`) | In-Memory JWT + HttpOnly Same-Origin Cookie (`Secure=true`) |
| **Session Cookie Policy** | `SameSite=Lax; HttpOnly; Secure=false` | `SameSite=Strict; HttpOnly; Secure=true` (via Netlify Proxy) | `SameSite=Strict; HttpOnly; Secure=true` |
| **Token Storage Invariant** | In-Memory only; Zero tokens in `localStorage` | In-Memory only; Zero tokens in `localStorage` | In-Memory only; Zero tokens in `localStorage` |
| **Payment Gateway Mode** | Razorpay Simulated / Test Mode (`rzp_test_...`) | Razorpay Sandbox (`rzp_test_...`) / Deterministic Mock | Razorpay Authoritative Live Gateway (`rzp_live_...`) |
| **Customer Notifications** | Local Console Logger (Zero Outbound Network) | Blackhole Sink / Staging Mailtrap Sandbox (No real clients) | Authoritative SMTP & Meta WhatsApp Business Cloud API |
| **DNS Management** | Local Hosts / Loopback (`127.0.0.1`) | Netlify DNS (`*.netlify.app`) | Cloudflare Authoritative DNS (Orange Cloud Proxied) |
| **Secrets Source** | Local `.env.local` (Uncommitted) | Netlify Environment Vault & Staging Server Secret Store | Cloudflare / Production Vault (Encrypted KMS / Vault) |
| **Cross-Environment Network Access** | Blocked from production | Cryptographically & Network Isolated from Production | Fully Isolated; Strictly Ingress Protected |
| **Legacy CRM Isolation** | Zero Firestore connections | Firestore writes permanently blocked (`Phase 5A Guard`) | Standby Fallback Target (`trufocus-photos.web.app`) |

---

## 2. STRICT CROSS-ENVIRONMENT BOUNDARY ASSERTIONS

1. **Zero Secret Overlap:** Secrets in the Staging Environment (JWT secret, cookie secret, database password, Redis token) must be independently generated 256-bit random keys. Under no condition may a production secret be reused in staging.
2. **Zero Ingress to Production DB:** Staging API instances must have zero network routes or IAM permissions to reach `trufocus_prod`.
3. **Frontend Guardrail:** If a build for `https://trufocus-crm-netlify.netlify.app` accidentally references `https://crm.trufocus.photos` or `https://api.trufocus.photos`, the build process must immediately abort.
