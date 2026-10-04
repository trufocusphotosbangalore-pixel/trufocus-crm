# TRUFOCUS STUDIO ERP — NETLIFY TEST FRONTEND DEPLOYMENT AUDIT

**Audit Date:** 2026-10-03  
**Target Test Origin:** `https://trufocus-crm-netlify.netlify.app/`  
**Classification:** READ-ONLY CONFIGURATION AUDIT  
**Scope:** Temporary Frontend Test Deployment Assessment  

---

## 1. EXECUTIVE SUMMARY

An architectural and security audit was conducted to determine whether the Trufocus Studio ERP frontend can be deployed to Netlify at `https://trufocus-crm-netlify.netlify.app/` for isolated UI testing without affecting production DNS (`crm.trufocus.photos`), PostgreSQL database state, or legacy Firebase data.

### Audit Summary:
* **Frontend Compilation & Routing:** **READY** (Build succeeds in ~1.03s; SPA fallback present).
* **Isolation from Production Domains & Firestore:** **READY** (Zero DNS coupling; direct Firestore writes permanently blocked).
* **API Routing & Cross-Origin Auth:** **BLOCKED / REQUIRES CONFIGURATION** (Backend CORS whitelist rejects Netlify; auth cookies enforce `SameSite=Strict`; frontend lacks dynamic `API_BASE_URL` injection).

---

## 2. DETAILED AUDIT CHECKLIST

| # | Audit Item | Classification | Technical Evidence & Analysis |
| :--- | :--- | :---: | :--- |
| **1** | **Frontend Framework & Build Command** | `READY` | **Framework:** React 19 (`react` 19.2.8, `react-dom` 19.2.8), Vite 8 (`vite` ^8.2.0), TypeScript 6.0, Tailwind CSS v4, React Router DOM 7.18.2.<br>**Build Command:** `npm run build` (`tsc -b && vite build`). Verified compilation passes cleanly. |
| **2** | **Production Build Directory** | `READY` | Output artifacts build to `dist/`. Aligns with `publish = "dist"` in `netlify.toml`. |
| **3** | **Existing `netlify.toml` Configuration** | `REQUIRES CONFIGURATION` | Contains `publish = "dist"` and `/* -> /index.html 200` SPA fallback. However, lacks `/api/v1/*` proxy/rewrite rules to an authoritative backend, and CSP header currently specifies `connect-src 'self' https: http://localhost:3001;`. |
| **4** | **Frontend Environment Variables** | `REQUIRES CONFIGURATION` | Requires standard client variables (`VITE_APP_NAME`, `VITE_APP_URL`, `VITE_FIREBASE_*`, `VITE_SUPABASE_*`). Missing an explicit `VITE_API_BASE_URL` or `VITE_API_URL` definition. |
| **5** | **Current API Base URL Configuration** | `REQUIRES CONFIGURATION` | In `src/api/client.ts`, `API_BASE_URL` is hardcoded as:<br>`window.location.origin.includes(':5173') ? 'http://localhost:3000' : ''`.<br>In `src/services/sessionService.ts`, `API_BASE_URL` is set to `''`.<br>On Netlify, requests resolve to relative URLs (`/api/v1/...`). Without a proxy, Netlify serves `index.html` (HTTP 200) instead of JSON. |
| **6** | **Localhost URL Usage in Frontend** | `READY` | The only reference in `src/` is a conditional check in `src/api/client.ts` evaluating `origin.includes(':5173')`. On Netlify, this condition is false and does not attempt to contact `localhost`. |
| **7** | **Usage of `crm.trufocus.photos`** | `READY` | The frontend source code does not hardcode `crm.trufocus.photos`. The domain exists solely in documentation and DNS records. Deploying to Netlify has zero impact on `crm.trufocus.photos`. |
| **8** | **Explicit `API_BASE_URL` Support** | `REQUIRES CONFIGURATION` | The API client and session service currently do not read `import.meta.env.VITE_API_BASE_URL`. They must be updated to consume an environment variable, or Netlify rewrite rules must route `/api/*`. |
| **9** | **CSP / `connect-src` Requirements** | `REQUIRES CONFIGURATION` | `netlify.toml` currently allows `connect-src 'self' https: http://localhost:3001;`. While `https:` permits general HTTPS traffic, it should be tightened to the specific deployed backend API domain to maintain enterprise CSP standards. |
| **10** | **CORS Requirements for Netlify Domains** | `BLOCKED` | The Fastify backend (`server/app.js`) strictly whitelists:<br>`['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173', 'https://crm.trufocus.photos', 'https://trufocus.photos']`.<br>`https://trufocus-crm-netlify.app` and `https://trufocus-crm-netlify.netlify.app` are rejected with `CORS Not Allowed`. |
| **11** | **Authentication Cookie Requirements** | `BLOCKED` | Refresh tokens are issued as `HttpOnly; SameSite=Strict; Secure`. If the frontend is hosted on Netlify while the API resides on another domain, modern browsers will block cross-origin credentials. Requires `SameSite=None; Secure` with partitioned cookies or a Netlify reverse proxy. |
| **12** | **API Netlify Origin Clearance** | `BLOCKED` | The backend API does not currently permit any `*.netlify.app` or `trufocus-crm-netlify.app` origin. |
| **13** | **React Router Netlify SPA Fallback** | `READY` | `netlify.toml` contains `[[redirects]] from = "/*" to = "/index.html" status = 200`. Deep links and route refreshes are fully supported. |
| **14** | **Remaining Firebase/Firestore Frontend Writes** | `READY` | All direct Firestore mutations in `src/services/firebase/db.ts` and `src/services/supabase/client.ts` are permanently intercepted and blocked by Phase 5A guard invariants. Zero Firestore writeback risk. |
| **15** | **Business Data in `localStorage`** | `READY` | Core ERP financial ledgers, audit logs, and authentication tokens are strictly kept in memory and HttpOnly cookies. Non-sensitive UI layout preferences and ephemeral drafts use segregated localStorage keys. |
| **16** | **Build-Time Secret Exposure in Bundle** | `READY` | Verified via bundle scan of `dist/assets/*.js`: `OPENAI_API_KEY` (`sk-proj...`), PostgreSQL passwords, Argon2 hashes, and JWT secrets are completely excluded from the bundle. Only public client SDK keys are included. |

---

## 3. REMEDIATION REQUIREMENTS (FOR FUTURE TEST CUTOVER)

Before an operational test deployment to Netlify can succeed, the following three prerequisites must be executed:

1. **Netlify API Proxying (`netlify.toml`):**
   Add a reverse proxy redirect to forward `/api/*` requests to the authoritative backend API:
   ```toml
   [[redirects]]
     from = "/api/*"
     to = "https://<deployed-backend-api-url>/api/:splat"
     status = 200
     force = true
   ```
2. **Backend CORS Clearance (`server/app.js`):**
   Add the Netlify test origins to `allowedOrigins` on the backend API:
   * `https://trufocus-crm-netlify.netlify.app`
   * `https://trufocus-crm-netlify.app`
3. **Session Cookie Strategy:**
   Using the Netlify reverse proxy (Requirement 1) ensures requests remain same-origin to the browser, allowing `SameSite=Strict` cookies to function seamlessly without breaking cross-origin security invariants.

---

## 4. FINAL VERIFICATION & VERDICT

* **Production DNS Integrity:** PRESERVED (`crm.trufocus.photos` untouched).
* **Database State:** PRESERVED (Zero schema or data modifications).
* **Legacy CRM & Firestore:** PRESERVED (Zero writes permitted).
* **Secret Protection:** VERIFIED (Zero build-time backend secret leakage).

### **NETLIFY TEST DEPLOYMENT:**
# **NO-GO** *(As currently configured)*

**Reason:** While the UI bundle builds cleanly and will render static screens, all backend authentication and API data operations will fail due to active CORS restrictions on the backend, lack of API base URL proxy configuration in `netlify.toml`, and cross-site `SameSite=Strict` cookie boundaries.
