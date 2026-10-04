# TRUFOCUS STUDIO ERP — NETLIFY TEST ENVIRONMENT PLAN
**Document Reference:** TRUFOCUS-STAGING-NETLIFY-v1.0  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Classification:** NON-PRODUCTION TEST & STAGING ARCHITECTURE PLAN  
**Status:** PROPOSED & BLOCKED ON STAGING INFRASTRUCTURE  

---

## 1. PURPOSE & GOVERNANCE BOUNDARIES

The purpose of this plan is to define a strictly isolated test and staging configuration for running the Trufocus Studio ERP frontend on Netlify at `https://trufocus-crm-netlify.netlify.app/`.

### Absolute Governance Constraints:
1. **Production Domain Integrity:** Under no circumstances shall `crm.trufocus.photos` or production DNS records be redirected, modified, or pointed to Netlify.
2. **Database Isolation:** Under no circumstances shall this test frontend connect directly to the live production PostgreSQL database (`trufocus_prod`) or mutate production financial tables.
3. **Legacy CRM Protection:** Legacy Firebase CRM (`trufocus-photos.web.app`) and Firestore collections remain completely isolated; direct frontend writes remain permanently disabled by Phase 5A invariants.
4. **No Weakening of Production Security:** The production Fastify API configuration (`https://crm.trufocus.photos`, strict CORS, `SameSite=Strict` cookies) will not be relaxed, degraded, or modified to accommodate test traffic.
5. **Zero Secret Leakage:** No private API keys (OpenAI, database passwords, JWT secrets, Razorpay secrets) shall be embedded in frontend builds, `VITE_*` environment variables, or committed configuration files.

---

## 2. FRONTEND API CONFIGURATION

The frontend build must consume an explicit, build-time validated backend API base URL:

### 2.1 Environment Variable Specification
* **Variable Name:** `VITE_API_BASE_URL`
* **Allowed Values:**
  * Development: `http://localhost:3001` or `/api` (when proxied via Vite dev server)
  * Staging / Netlify: `https://api-staging.trufocus.photos` (or `/api` when proxied via `netlify.toml`)
  * Production: `https://crm.trufocus.photos` (or relative `/api` on same-origin production distribution)

### 2.2 Build Guard Requirement
The frontend build pipeline must execute an environment assertion script prior to `vite build`:
```typescript
// Proposed Build Assertion Guard (src/config/envCheck.ts)
const apiBase = import.meta.env.VITE_API_BASE_URL;
if (!apiBase && import.meta.env.PROD) {
  throw new Error(
    '[FATAL BUILD ERROR] VITE_API_BASE_URL is not defined. ' +
    'Production and staging builds require an explicit authoritative API endpoint.'
  );
}
```

---

## 3. TEST API ORIGIN & INFRASTRUCTURE STATUS

### 3.1 Hostname Requirement
* **Target Staging Hostname:** `https://api-staging.trufocus.photos`

### 3.2 Current Infrastructure Verification
* **DNS Resolution Check:** `api-staging.trufocus.photos` does not currently exist in authoritative DNS.
* **Server Process Check:** No dedicated staging Fastify cluster is currently provisioned or running.
* **Verdict:** 
  > **STAGING API REQUIRED**  
  > In accordance with production governance rules, we do not invent hostnames, route test traffic to production APIs, or modify production ingress routing. Staging API provisioning must occur on dedicated staging infrastructure before deployment.

---

## 4. CORS POLICY (STAGING API)

When the dedicated staging Fastify backend is provisioned, CORS must be configured with zero wildcards:

```javascript
// Dedicated Staging CORS Configuration (Staging API Only)
const allowedStagingOrigins = [
  'https://trufocus-crm-netlify.netlify.app'
];

app.register(fastifyCors, {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (allowedStagingOrigins.includes(origin)) {
      return cb(null, true);
    }
    return cb(new Error('CORS Not Allowed for Origin: ' + origin), false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id', 'X-User-Role', 'X-CSRF-Token'],
  maxAge: 86400,
});
```

* **Forbidden Origins:** `*`, `*.netlify.app` (wildcards), `http://*`, and any unvetted domains.
* **Production Status:** Production CORS configuration in `server/app.js` remains 100% unchanged.

---

## 5. AUTHENTICATION & SECURE COOKIE STRATEGY

### 5.1 The Cross-Site Architectural Challenge
The Netlify test frontend (`https://trufocus-crm-netlify.netlify.app`) and the Staging API (`https://api-staging.trufocus.photos`) reside on different public registered domains (`.netlify.app` vs `.trufocus.photos`).

Modern browser privacy policies (Chrome Third-Party Cookie Deprecation, Safari ITP, Firefox Enhanced Tracking Protection) block cross-site cookies with `SameSite=Strict` and restrict `SameSite=Lax` on asynchronous fetch requests.

### 5.2 Evaluated Authentication Architecture Options

| Strategy | Architecture | Cookie Attributes | Security & Browser Compatibility Assessment |
| :--- | :--- | :--- | :--- |
| **Option A (Insecure Workaround)** | Store Refresh Tokens in `localStorage` | N/A | **REJECTED.** Violates Target Architecture Mandate 5. Vulnerable to XSS token theft. |
| **Option B (Direct Cross-Site)** | Frontend calls `https://api-staging.trufocus.photos` directly | `SameSite=None; Secure; HttpOnly; Partitioned` | **COMPLEX.** Requires Anti-CSRF double-submit token headers (`X-CSRF-Token`) and CHIPS (Cookies Having Independent Partitioned State) support. Prone to silent cookie drops in privacy-hardened browsers. |
| **Option C (Recommended Reverse Proxy)** | Netlify proxies `/api/*` to `https://api-staging.trufocus.photos/api/*` | `SameSite=Strict; Secure; HttpOnly` | **RECOMMENDED.** From the browser's vantage point, API requests are same-origin (`/api/*`). Full `SameSite=Strict` security is preserved; zero cross-origin cookie drops; zero client code alterations needed. |

### 5.3 Staging Cookie Configuration (Option C - Netlify Proxy Pattern)
```javascript
// Staging Fastify Auth Route Cookie Spec
reply.setCookie(REFRESH_COOKIE_NAME, rawToken, {
  path: '/api/v1/auth',
  httpOnly: true,
  sameSite: 'strict',
  secure: true,
  maxAge: REFRESH_MAX_AGE_SEC,
});
```

---

## 6. CONTENT SECURITY POLICY (CSP)

The Netlify test frontend must enforce a strict, tailored CSP header restricting all API connections to the staging endpoint:

```toml
# Proposed netlify.toml for Staging Test Environment
[build]
  command = "npm run build"
  publish = "dist"

# SPA Client-Side Routing Fallback
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

# Recommended Same-Origin API Proxy (Option C)
[[redirects]]
  from = "/api/*"
  to = "https://api-staging.trufocus.photos/api/:splat"
  status = 200
  force = true

[[headers]]
  for = "/*"
  [headers.values]
    X-Frame-Options = "DENY"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "camera=(), microphone=(), geolocation=()"
    Strict-Transport-Security = "max-age=31536000; includeSubDomains; preload"
    Content-Security-Policy = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self' https://api-staging.trufocus.photos; frame-ancestors 'none';"
```

---

## 7. DATABASE ISOLATION

### 7.1 Policy & Requirement
* The Netlify test environment must connect **exclusively** to an independent, isolated staging PostgreSQL instance or dedicated staging schema: `trufocus_staging`.
* Under no circumstances shall test users or automated smoke tests execute against `trufocus_prod`.
* Current Status:
  > **STAGING DATABASE REQUIRED**  
  > No dedicated staging PostgreSQL instance is currently provisioned. In accordance with system instructions, no database shall be created automatically without human operational approval.

---

## 8. REDIS ISOLATION

* **Requirement:** Dedicated staging Redis instance or isolated logical database index (e.g. `REDIS_DB_INDEX=1`) with namespace prefix `trufocus:staging:`.
* **Purpose:** Ensures test refresh tokens, rate-limit counters, and broadcast events never interfere with or invalidate production active sessions.

---

## 9. CLOUDFLARE R2 OBJECT STORAGE ISOLATION

* **Requirement:** Staging asset bucket `trufocus-storage-staging` or bucket path prefix isolation (`staging/`).
* **Purpose:** Prevents test uploads, sample contract PDFs, or test file deletions from touching real client photographic assets or signed production contracts.

---

## 10. PAYMENTS (SANDBOX MODE)

* **Configuration:** Staging backend must strictly load Razorpay Test Mode keys:
  * `RAZORPAY_KEY_ID`: `rzp_test_...`
  * `RAZORPAY_KEY_SECRET`: Test secret
* **Invariant:** Live payments (`rzp_live_...`) are strictly prohibited in the Netlify test environment.

---

## 11. NOTIFICATIONS (BLACKHOLED / MOCK MODE)

* **Email:** SendGrid / SES / SMTP routed to sandbox sink (e.g. Mailhog, Mailtrap, or test blackhole logger).
* **WhatsApp Business API:** Test sandbox phone number or mock sender service.
* **Invariant:** Zero real SMS, email, or WhatsApp alerts may be transmitted to actual studio clients during test operations.

---

## 12. COMPREHENSIVE 3-TIER ENVIRONMENT MATRIX

| Parameter | Development | Staging / Netlify Test | Production |
| :--- | :--- | :--- | :--- |
| **Environment Identifier** | `development` | `staging` | `production` |
| **Frontend URL** | `http://localhost:5173` | `https://trufocus-crm-netlify.netlify.app` | `https://crm.trufocus.photos` |
| **API Base URL** | `http://localhost:3001` | `https://api-staging.trufocus.photos` | `https://api.trufocus.photos` |
| **Hosting Target (UI)** | Local Vite Dev Server | Netlify (`dist/`) | Cloudflare Pages / CDN |
| **Hosting Target (API)** | Local Node.js (`server/`) | Dedicated Staging Fastify Cluster | Production Fastify Cluster |
| **PostgreSQL Database** | `trufocus_dev` (Local) | `trufocus_staging` (Isolated Cloud) | `trufocus_prod` (Managed Cloud) |
| **Redis Cache & Session** | Local Redis (`db 0`) | Staging Redis (`db 1` / prefix) | Production Redis (`db 0`, TLS) |
| **R2 Object Storage** | Local / Mock Storage | `trufocus-storage-staging` | `trufocus-storage-prod` |
| **Authentication Cookies** | `SameSite=Lax; Secure=false` | `SameSite=Strict; Secure=true` (via Proxy) | `SameSite=Strict; Secure=true` |
| **Payment Mode** | Razorpay Sandbox (`rzp_test`) | Razorpay Sandbox (`rzp_test`) | Razorpay Live (`rzp_live`) |
| **Notification Mode** | Console Logger / Mock | Blackhole Sink / Sandbox | Authoritative SMTP & Meta API |
| **DNS Management** | Local Hosts (`127.0.0.1`) | Netlify DNS (`*.netlify.app`) | Cloudflare Authoritative DNS |
| **Tenant Isolation** | Single Dev Tenant | Multi-Tenant Test Data | Strict PostgreSQL RLS Multi-Tenant |
| **Financial Baseline** | Mock Data | Isolated Staging Baseline | Canonical Baseline (₹4,90,620.00) |
