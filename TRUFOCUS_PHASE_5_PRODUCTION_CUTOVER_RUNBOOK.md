# TRUFOCUS STUDIO ERP — PRODUCTION CUTOVER RUNBOOK
**Document Reference**: `TRUFOCUS-OPS-CUTOVER-V5`  
**Target System**: Production Cloudflare Edge + Fastify API + Managed PostgreSQL 16 + Redis Cluster + Cloudflare R2  
**Legacy System**: Firebase Firestore + Browser LocalStorage Operational CRM  
**Status**: APPROVED FOR DRILL EXECUTION — LIVE CUTOVER PENDING CLIENT FRONTEND COMPONENT MIGRATION  
**Classification**: STRICT PRIVILEGED OPERATIONAL RUNBOOK  

---

## 1. PURPOSE & APPLICABILITY

This runbook defines the authoritative, repeatable, and reversible procedure for transitioning Trufocus.photos operations from the temporary legacy CRM (Firestore / LocalStorage) to the hardened multi-tenant Trufocus Studio ERP (PostgreSQL / Fastify / Redis / R2).

> [!CAUTION]
> **ABSOLUTE FREEZE ENFORCEMENT**: No cutover action may be initiated without written authorization from the System Lead and Master Architect. During the freeze window, zero writes are permitted to the legacy CRM. If any financial discrepancy or data corruption is detected, execute the **Rollback Runbook** immediately.

---

## 2. CUTOVER TEAM & COMMUNICATIONS

| Role | Responsibility | Lead Contact |
| :--- | :--- | :--- |
| **Incident & Cutover Commander** | Overall orchestration, Go/No-Go decisions, timeline adherence | System Architect |
| **Database Lead** | Final ETL snapshot, PostgreSQL schema migration, RLS verification | Senior Database Engineer |
| **Backend & Cloud Lead** | Fastify API deployment, Redis provisioning, R2 bucket synchronization | DevOps Lead |
| **Edge & Security Lead** | Cloudflare DNS cutover, SSL certificates, WAF rules, Token rotation | Security Architect |
| **QA & Verification Lead** | Post-cutover smoke test execution, financial checksum reconciliation | QA Lead |
| **Business Liaison** | Studio staff communications, client notification, maintenance window notice | Studio Operations Manager |

### Dedicated Communication Channels
- **Command War Room**: `https://meet.google.com/trufocus-cutover-war-room`
- **Internal Ops Channel**: `#trufocus-production-cutover` (Slack/Discord)
- **Live Status Page**: `https://status.trufocus.photos`

---

## 3. TIMELINE & PRE-CUTOVER PREPARATION (-72H TO T-0)

```mermaid
flowchart TD
    T72["T-72h: Maintenance Window Announcement"] --> T24["T-24h: Production Infra Provisioning & Staging Checksum Match"]
    T24 --> T04["T-4h: Master Backups & Snapshot Verification"]
    T04 --> T00["T-0: Maintenance Freeze & Legacy Write Lockdown"]
    T00 --> T15["T+15m: Final Delta ETL & Financial Invariant Check"]
    T15 --> T30["T+30m: Production Schema Verification & RLS Confirmation"]
    T30 --> T45["T+45m: DNS & Cloudflare Routing Switch"]
    T45 --> T60["T+60m: Smoke Tests & Operations Re-open"]
```

### Pre-Cutover Checklist (T-72h to T-0)
- [ ] **Maintenance Announcement (T-72h)**: Notify studio managers, photographers, and editing staff of the scheduled 2-hour maintenance window (recommended Sunday 22:00 IST – Monday 00:00 IST).
- [ ] **Production Infrastructure Verification (T-24h)**:
  - Managed PostgreSQL 16 instance provisioned with SSL enforcement (`sslmode=require`).
  - Redis instance provisioned with AUTH, TLS, and memory eviction set to `noeviction`.
  - Cloudflare R2 production bucket (`trufocus-storage-prod`) provisioned with CORS headers and IAM least-privilege tokens.
- [ ] **Production Environment File (.env)**:
  - Generated using strictly validated 256-bit cryptographically random tokens (0 default placeholders).
  - Validated using `server/config/environment.js` in production mode.
- [ ] **Final Pre-Cutover Backup (T-4h)**:
  - Execute automated encrypted staging backup: `node -e "import('./server/db/backupService.js').then(m => m.default.createBackup({ backupLabel: 'pre_cutover_freeze' }))"`
  - Verify unencrypted SHA-256 integrity and AES-256-GCM authentication tag.

---

## 4. PHASE 1: PRE-CUTOVER LOCKDOWN (T-00:00 TO T+00:15)

### Step 1.1: Lock Legacy CRM to Read-Only
1. Deploy maintenance banner and read-only write guard to legacy frontend:
   ```javascript
   // Client local write guard active
   localStorage.setItem('TRUFOCUS_MAINTENANCE_LOCK', 'true');
   ```
2. In Firebase Console, activate Firestore Security Rules read-only lock:
   ```rules
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read: if request.auth != null;
         allow write: if false; // COMPLETE WRITE LOCKDOWN
       }
     }
   }
   ```
3. Verify legacy frontend displays: *"Trufocus ERP is currently undergoing scheduled production cutover. All records are in read-only mode."*

### Step 1.2: Take Final Immutable Snapshot
1. Run final immutable ETL extraction script:
   ```bash
   node server/etl/extractFirestore.js --mode=final-cutover --out=data/cutover_snapshot_final.json
   ```
2. Compute and document the canonical snapshot SHA-256:
   ```bash
   sha256sum data/cutover_snapshot_final.json > data/cutover_snapshot_final.sha256
   cat data/cutover_snapshot_final.sha256
   ```
3. Confirm snapshot matches canonical financial baseline:
   - Invoiced: `₹4,90,620.00`
   - Received: `₹1,44,000.00`
   - Balance Due: `₹3,46,620.00`
   - Discrepancy: `₹0.00`

---

## 5. PHASE 2: CUTOVER EXECUTION (T+00:15 TO T+00:45)

### Step 2.1: Production Database Migration
1. Apply production schema and Row-Level Security policies:
   ```bash
   psql "$DATABASE_URL" -f server/db/schema_v2.sql
   psql "$DATABASE_URL" -f server/db/rls_policies.sql
   ```
2. Verify RLS is forced on all tenant tables:
   ```sql
   SELECT relname, relrowsecurity, relforcerowsecurity 
   FROM pg_class 
   WHERE relname IN ('customers', 'work_orders', 'invoices', 'payments', 'ledger_entries');
   ```
   *Expected output: `relrowsecurity = true`, `relforcerowsecurity = true` across all tables.*

### Step 2.2: Execute Production Data Ingestion
1. Ingest final snapshot into production PostgreSQL:
   ```bash
   NODE_ENV=production DATABASE_ENV=production node server/staging/migrationRunner.js --target=production --snapshot=data/cutover_snapshot_final.json
   ```
2. Run database financial invariant validation:
   ```sql
   SELECT 
     (SELECT COALESCE(SUM(net_amount), 0) FROM work_orders) AS total_invoiced,
     (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'completed') AS total_received,
     (SELECT COALESCE(SUM(balance_due), 0) FROM work_orders) AS total_balance;
   ```
   *Gate Requirement: Total Invoiced (`₹4,90,620.00`) - Total Received (`₹1,44,000.00`) = Balance (`₹3,46,620.00`). Variance must be EXACTLY `₹0.00`.*

### Step 2.3: Start Fastify API & Redis Cluster
1. Launch production API processes under PM2 / Docker container cluster:
   ```bash
   pm2 start ecosystem.config.cjs --env production
   ```
2. Verify health and readiness probes:
   ```bash
   curl -I https://api.trufocus.photos/health
   curl -I https://api.trufocus.photos/ready
   ```
   *Expected response: HTTP 200 OK with `database: connected`, `redis: connected`.*

### Step 2.4: DNS & Cloudflare Routing Switch
1. In Cloudflare DNS Dashboard:
   - Point `crm.trufocus.photos` CNAME to production ERP frontend distribution.
   - Point `api.trufocus.photos` A/AAAA to production Load Balancer / Fastify gateway.
2. Purge Cloudflare Edge Cache:
   ```bash
   curl -X POST "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/purge_cache" \
     -H "Authorization: Bearer ${CF_PURGE_TOKEN}" \
     -H "Content-Type: application/json" \
     -d '{"purge_everything":true}'
   ```
3. Verify SSL certificate validity and HSTS headers on live domain:
   ```bash
   curl -sI https://crm.trufocus.photos | grep -E "Strict-Transport-Security|X-Frame-Options"
   ```

---

## 6. PHASE 3: VERIFICATION & SMOKE TESTING (T+00:45 TO T+01:15)

The QA Lead and Security Architect must independently execute and sign off the following verification gates on the live domain:

| Test ID | Procedure | Expected Result | Sign-off |
| :--- | :--- | :--- | :--- |
| **SMOKE-01** | Production Admin Login | Successful login with Argon2id hash; sets HttpOnly cookie | [ ] PASS |
| **SMOKE-02** | Customer Search | Maseeha resolves with primary phone 9535408514 and alt 7204031353 | [ ] PASS |
| **SMOKE-03** | Work Order Audit | Order TF-2026-001 loads with full deliverable breakdown | [ ] PASS |
| **SMOKE-04** | Direct POS Billing | Direct walk-in studio rental creates invoice, receipt, and ledger credit | [ ] PASS |
| **SMOKE-05** | Customer Portal Link | Hashed portal token loads customer review page without internal data | [ ] PASS |
| **SMOKE-06** | Studio Booking Engine | Booking created; collision detection blocks overlapping time slot | [ ] PASS |
| **SMOKE-07** | RLS Boundary Check | Staff in Tenant A cannot query Tenant B records (HTTP 403 / 0 rows) | [ ] PASS |
| **SMOKE-08** | Financial Immutability | Attempted UPDATE on completed payment or ledger entry throws 403 | [ ] PASS |

---

## 7. PHASE 4: POST-CUTOVER STABILIZATION & MONITORING (T+01:15 TO T+24:00)

### Stabilization Timeline
- **T+01:15**: Reopen ERP system to staff and studio operations.
- **T+02:00 (1-Hour Check)**:
  - Error rate must remain < 0.1%.
  - API P95 latency must remain < 50ms.
  - Redis memory and connection pool stability verified.
- **T+05:00 (4-Hour Check)**:
  - Audit logs verified for unauthorized access attempts.
  - Review all direct sales and work order status updates created since cutover.
- **T+24:00 (1-Day Check)**:
  - Perform daily backup verification drill.
  - Reconcile double-entry ledger totals against payment gateway settlement statements.

### Legacy Decommissioning Schedule
1. **Days 1–30**: Legacy Firestore retained in strictly **READ-ONLY** state for historical audit and reference.
2. **Day 30**: Final cold-storage export of Firestore documents to encrypted R2 bucket archive (`trufocus-archive-2026`).
3. **Day 35**: Permanent teardown and deletion of legacy Firestore project and Firebase credentials.

---

## 8. ROLLBACK RUNBOOK (ABSOLUTE EMERGENCY REVERSAL)

### Automatic Rollback Triggers (ABORT CRITERIA)
If ANY of the following conditions occur during the cutover window or first 4 hours of operation, an immediate rollback MUST be triggered:
1. **Financial Invariant Failure**: Financial variance $> ₹0.00$ detected between legacy records and PostgreSQL ledger.
2. **Data Loss / Entity Truncation**: Customer records, work orders, or payments missing or corrupt.
3. **Critical Security Failure**: RLS leak observed (Tenant A able to view Tenant B data) or portal token compromise.
4. **Service Unavailability**: API error rate $> 1.0\%$ or P95 latency $> 500\text{ms}$ sustained for $> 10$ minutes.
5. **Payment Gateway Block**: Webhook signature verification failures preventing payment capture.

### Rollback Execution Steps (Target RTO: < 15 Minutes)

```mermaid
flowchart TD
    TRIG["Rollback Trigger Activated"] --> DNS["1. Cloudflare DNS Revert to Legacy CRM (TTL: 60s)"]
    DNS --> FLUSH["2. Purge Cloudflare Edge Cache"]
    FLUSH --> APP["3. Stop Fastify Production API Services"]
    APP --> UNLOCK["4. Unlock Legacy Firestore Security Rules (Re-enable Writes)"]
    UNLOCK --> POST["5. Execute Post-Rollback Reconciliation & Customer Notice"]
```

1. **Step 1: Revert Cloudflare DNS (T+0m)**:
   - Change `crm.trufocus.photos` DNS target back to Legacy CRM hosting origin.
   - Execute Cloudflare edge cache purge:
     ```bash
     curl -X POST "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/purge_cache" -d '{"purge_everything":true}'
     ```
2. **Step 2: Stop Production Fastify API (T+3m)**:
   - Stop API processes to prevent any further writes to PostgreSQL:
     ```bash
     pm2 stop trufocus-api-prod
     ```
3. **Step 3: Restore Legacy Firestore Write Permissions (T+5m)**:
   - In Firebase Console, re-apply operational Firestore security rules:
     ```rules
     rules_version = '2';
     service cloud.firestore {
       match /databases/{database}/documents {
         match /{document=**} {
           allow read, write: if request.auth != null;
         }
       }
     }
     ```
4. **Step 4: Notify Studio Team & Reopen Legacy Operations (T+10m)**:
   - Send operational broadcast to all staff: *"Cutover aborted due to verification anomaly. All staff must continue operating exclusively on the legacy CRM."*
5. **Step 5: Post-Rollback Audit & Post-Mortem (T+24h)**:
   - Convene Incident Review within 24 hours.
   - Analyze root cause of trigger condition using structured Fastify logs and PostgreSQL logs.
   - Do not schedule re-cutover until root cause is remedied and verified in staging.

---

## 9. CUTOVER SIGN-OFF MATRIX

| Role | Name | Status | Signature / Date |
| :--- | :--- | :--- | :--- |
| **System Lead** | Senior Principal Engineer | VERIFIED (RUNBOOK READY) | *Pending UI Migration* |
| **Security Lead** | Security Architect | VERIFIED (CONTROLS ACTIVE) | *Pending UI Migration* |
| **Database Lead** | Lead Database Engineer | VERIFIED (MIGRATION PROVEN) | *Pending UI Migration* |
| **DevOps Lead** | Infrastructure Lead | VERIFIED (INFRASTRUCTURE READY)| *Pending UI Migration* |
| **Business Owner** | Managing Director / Owner | ACKNOWLEDGED | *Pending UI Migration* |
