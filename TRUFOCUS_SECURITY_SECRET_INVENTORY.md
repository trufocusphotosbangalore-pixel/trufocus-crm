# TRUFOCUS STUDIO ERP — SECURITY SECRET INVENTORY & EXPOSURE AUDIT
**Document Reference:** TRUFOCUS-SEC-INV-2026-v1.0  
**Audit Date:** October 2, 2026  
**Auditor:** Antigravity Senior Security & DevOps Council  
**Classification:** STRICT SECURITY AUDIT & SECRET REMEDIATION REGISTER  
**Redaction Policy:** ALL SECRET VALUES REPLACED WITH [REDACTED]  

---

## 1. COMPREHENSIVE SECRET DISCOVERY SUMMARY

A complete scan was conducted across the source code, environment files, git configurations, and build assets. A total of **8 distinct secret exposure vectors** were identified.

---

## 2. DISCOVERED SECRET INVENTORY TABLE

| Secret Identifier | Secret Type | Discovered Location | Risk Level | Upstream Provider | Exposure Status |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **SEC-INV-01** | GitHub Personal Access Token (PAT) | `.git/config` (remote origin URL) | **CRITICAL** | GitHub | Exposed in git remote configuration; full repo write scope |
| **SEC-INV-02** | Master Admin Plaintext Password | `src/services/firebase/auth.ts` (Lines 47-50) | **CRITICAL** | Trufocus Studio App | Hardcoded in client-side bundle |
| **SEC-INV-03** | Demo Staff Plaintext Passwords | `src/services/firebase/auth.ts` (Lines 88-91) | **CRITICAL** | Trufocus Studio App | Hardcoded in client-side bundle |
| **SEC-INV-04** | Fallback Passwords in Supabase Auth | `src/services/supabase/auth.ts` (Lines 89-95) | **CRITICAL** | Trufocus Studio App | Hardcoded in client-side bundle |
| **SEC-INV-05** | UI Auto-Fill Demo Passwords | `src/pages/auth/Login.tsx` (Lines 369-372) | **HIGH** | Trufocus Studio App | Rendered directly on Login screen buttons |
| **SEC-INV-06** | Default Temp Password in Employee Service | `src/services/employeeService.ts` (Line 144) | **HIGH** | Trufocus Studio App | Default password assigned to newly created employees |
| **SEC-INV-07** | Client-Minted JWT & Mock HMAC Token | `src/services/sessionService.ts` (Lines 115-128) | **CRITICAL** | Custom Token Engine | Insecure client-side token generation; mock signatures |
| **SEC-INV-08** | OpenAI API Secret Key | `.env` (`OPENAI_API_KEY`) | **HIGH** | OpenAI | Stored in local environment file; proxied by server |
| **SEC-INV-09** | Supabase Anon Key & URL | `.env` & `.env.local` (`VITE_SUPABASE_ANON_KEY`) | **MEDIUM** | Supabase | Client-side publishable key, but exposed without RLS |
| **SEC-INV-10** | Firebase API Key & Project Config | `.env` & `src/services/firebase/client.ts` | **MEDIUM** | Google Firebase | Public client SDK keys, but Firestore rules unauthenticated |

---

## 3. DETAILED EXPOSURE FORENSICS

### SEC-INV-01: GitHub Personal Access Token (PAT)
- **Path:** `.git/config`
- **Details:** The remote origin URL contained an active PAT: `https://[REDACTED]@github.com/trufocusphotosbangalore-pixel/trufocus-crm.git`.
- **Impact:** Anyone with clone access or local repo inspection can push commits, overwrite branches, or extract code.
- **Action Required:** 
  1. **MANUAL UPSTREAM REVOCATION AT GITHUB.COM** (Cannot be revoked programmatically by agent).
  2. Strip token from local `.git/config` and switch to SSH or standard HTTPS.

### SEC-INV-02: Master Admin Passwords
- **Path:** `src/services/firebase/auth.ts` (Lines 42-50)
- **Hardcoded Values:**
  - Email: `owner@trufocusphotos.com`
  - Password 1: `[REDACTED]`
  - Password 2: `[REDACTED]`
  - Password 3: `[REDACTED]`
- **Impact:** Allows anyone inspecting compiled client JavaScript in Chrome DevTools to log in as Master Admin.
- **Action Required:** Remove all hardcoded password strings from `auth.ts`. Replace with server-side password verification.

### SEC-INV-03 & 04: Demo Staff Accounts & Supabase Fallbacks
- **Paths:** `src/services/firebase/auth.ts` and `src/services/supabase/auth.ts`
- **Accounts:**
  - `photographer01@trufocusphotos.com`: `[REDACTED]`
  - `sales.manager@trufocusphotos.com`: `[REDACTED]`
  - `video.editor@trufocusphotos.com`: `[REDACTED]`
- **Impact:** Unauthorized staff impersonation.
- **Action Required:** Completely remove fallback demo credential dictionaries from source files.

### SEC-INV-05: Login Screen Auto-Fill Buttons
- **Path:** `src/pages/auth/Login.tsx` (Lines 368-373)
- **Impact:** Plaintext passwords compiled into JSX templates.
- **Action Required:** Remove "Quick Demo Role Auto-Fill" button group and associated credential props.

### SEC-INV-07: Client-Minted JWT & LocalStorage Refresh Token Vault
- **Path:** `src/services/sessionService.ts`
- **Impact:**
  - Token signing occurs in browser using random string as signature (`mockSignature`).
  - Refresh tokens stored in `localStorage` key `trufocus_auth_vault_v2`.
  - Non-functional `HttpOnly` cookie attempted via JavaScript `document.cookie`.
- **Action Required:**
  - Decommission client-side JWT generation.
  - Route authentication through backend Fastify server issuing genuine `HttpOnly; Secure; SameSite=Strict` cookies.
