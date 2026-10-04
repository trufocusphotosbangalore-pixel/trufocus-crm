# TRUFOCUS STUDIO ERP — ARCHITECTURAL & OPERATIONAL RISK REGISTER
**Document Reference:** TRUFOCUS-RISK-2026-v2.0  
**Version:** 2.1.0 (Production Master — Post-Review V2)  
**Status:** ACTIVE RISK INVENTORY & MITIGATION PLAN  
**Security & Architecture Lead:** Antigravity Risk & Governance Council  

---

## 1. RISK ASSESSMENT METHODOLOGY

Risks are classified based on a standard Probability vs Impact scoring model:
- **Probability (P)**: 1 (Rare), 2 (Unlikely), 3 (Possible), 4 (Likely), 5 (Almost Certain)
- **Impact (I)**: 1 (Negligible), 2 (Minor), 3 (Moderate), 4 (Major), 5 (Catastrophic)
- **Risk Score (RS)**: $P 	imes I$
  - **Critical Risk (Score 16 - 25)**: Immediate architectural blocker. Requires mitigation before any production deployment.
  - **High Risk (Score 10 - 15)**: Significant operational/security hazard. Requires formal mitigation plan.
  - **Medium Risk (Score 5 - 9)**: Manageable technical debt. Mitigated during standard release cycles.
  - **Low Risk (Score 1 - 4)**: Minor cosmetic or non-critical issue.

---

## 2. COMPREHENSIVE RISK INVENTORY MATRIX

| Risk ID | Category | Risk Description | P | I | RS | Trigger Event | Mitigation Strategy | Contingency Plan | Owner |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| **RISK-SEC-01** | Security | Exposed GitHub PAT in repository config | 5 | 5 | **25** | External attacker scans commit history or clone URL | Immediately revoke token in GitHub UI; purge git reflogs; switch to SSH deploy keys with read-only scopes. | Rotate all cloud credentials, assume repository compromised. | DevOps / Sec |
| **RISK-SEC-02** | Security | Plaintext admin passwords hardcoded in source | 5 | 5 | **25** | Browser devtools inspection or JS bundle extraction | Purge all credentials from `auth.ts`; enforce Argon2id server-side authentication; mandatory password reset on migration. | Force expire all existing sessions across platform. | Backend / Sec |
| **RISK-SEC-03** | Security | Client-side JWT forgery & fake HttpOnly cookies | 5 | 4 | **20** | Attacker mints custom admin JWT in browser console | Move JWT signing to backend API with server-side HMAC/RSA secret; issue genuine HttpOnly cookies via backend headers. | Blacklist compromised tokens in Redis cache. | Backend / Sec |
| **RISK-DATA-01** | Data Loss | Monolithic 1MB Firestore array limit breach | 4 | 5 | **20** | Studio accumulates 50+ detailed orders with deliverables | Migrate immediately to normalized PostgreSQL schema with individual rows per order; decommission monolithic array. | Emergency split of `main` document into partitioned arrays. | Database Lead |
| **RISK-DATA-02** | Data Loss | LocalStorage Direct Sales & File Attachment loss | 4 | 5 | **20** | User clears browser cache or changes computer | Route all Direct Billing writes to PostgreSQL; upload files directly to Cloudflare R2 / S3 via presigned URLs. | Daily automated LocalStorage backup prompt until cutover. | Fullstack Lead |
| **RISK-MIG-01** | Migration | Historical data corruption during Firestore-to-PG migration | 3 | 5 | **15** | Malformed legacy JSON payload breaks schema constraint | Implement automated dry-run validation script; enforce foreign-key fallback handlers; preserve read-only Firestore snapshot. | Rollback to Firestore read-only mode and restore backup. | Database Lead |
| **RISK-CONC-01** | Concurrency | Multi-user edit overwrite race conditions | 4 | 4 | **16** | Two staff members update same work order simultaneously | Implement optimistic locking (`updated_at` check / version column) and real-time WebSocket state propagation. | Show diff modal to user resolving conflicting fields. | Backend Lead |
| **RISK-FIN-01** | Financial | Razorpay payment webhook spoofing / false capture | 3 | 5 | **15** | Malicious client posts forged payment ID to API | Enforce strict HMAC-SHA256 signature verification on backend; only mark orders paid upon validated webhook. | Manual reconciliation dashboard against Razorpay portal. | Finance / Sec |
| **RISK-PERF-01** | Performance | Heavy Base64 image payload crashing mobile devices | 4 | 3 | **12** | Photographer uploads 10MB raw contract scan | Restrict uploads to binary multipart directly to S3/R2; enforce client-side thumbnail generation (WebP). | Limit client preview resolution to 1080p. | Frontend Lead |
| **RISK-TEN-01** | Multi-Tenant | Cross-tenant data leakage via developer query bug | 2 | 5 | **10** | Backend query omits `WHERE tenant_id = ?` clause | Enforce PostgreSQL Row Level Security (RLS) at database engine level; context-bound connection session variables. | Automated tenant isolation audit test suite running on PR. | Architect |
| **RISK-SEC-04** | Security | Unrevoked PAT persists in GitHub account after git config cleansing | 5 | 5 | **25** | Git config updated, but token remains valid at GitHub | Mandate Step 2 of Secret Protocol: Revoke token directly at GitHub developer settings before altering local files. | Audit GitHub audit logs for token access history. | Security Lead |
| **RISK-FIN-02** | Financial | Concurrent webhook deliveries causing duplicate ledger entries | 3 | 5 | **15** | Network glitch causes Razorpay to dispatch webhook simultaneously across two TCP connections | Implement `payment_webhook_events` unique table constraint and `SERIALIZABLE` database transactions. | Daily automated reconciliation script flagging unbalanced ledger transactions. | Finance Lead |
| **RISK-MIG-02** | Migration | Staff member clears browser cache before running Legacy Migration Tool | 3 | 4 | **12** | Browser cache cleared or hard reset before clicking "Migrate Data" | Provide pre-migration prompt instructing staff not to clear history; export offline JSON backup immediately upon opening ERP. | File recovery from historical PDF invoice printouts / email threads. | Fullstack Lead |

---

## 3. INCIDENT RESPONSE & DISASTER RECOVERY PROTOCOLS

### 3.1 Protocol A: Credential Compromise Response
1. **Immediate Revocation**: Invalidate all active tokens and sessions in `sessions` table (`UPDATE sessions SET revoked_at = NOW()`).
2. **Secret Rotation**: Re-generate database passwords, JWT signing secrets, and cloud storage access keys.
3. **Audit Inspection**: Query `audit_logs` for suspicious IP addresses, role modifications, or unauthorized data exports.
4. **Mandatory Re-Authentication**: Require all studio administrators to authenticate with fresh credentials.

### 3.2 Protocol B: Database Migration Failure & Recovery
1. **Pre-Migration Safety Snapshot**: Complete logical dump (`pg_dump`) and raw JSON export of all Firestore collections.
2. **Dry-Run Validation**: Migration engine must parse 100% of historical records in a staging database sandbox.
3. **Parity Check**: Automated reconciliation script verifies:
   - `Count(Legacy Work Orders) === Count(PG Work Orders)`
   - `Sum(Legacy Advances) === Sum(PG Work Order Advances)`
   - `Count(Legacy Invoices) === Count(PG Invoices)`
4. **Instant Abort Threshold**: If any discrepancy exceeds 0.00% on financial totals, the migration halts immediately with no write to production tables.
