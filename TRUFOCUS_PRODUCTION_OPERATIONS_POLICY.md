# TRUFOCUS STUDIO ERP — PRODUCTION OPERATIONS POLICY
**Controlled Live Operations, Change Governance & Architectural Invariants**

**Policy Reference**: `TRUFOCUS-POLICY-PROD-OPS-20261003`  
**Effective Date**: `2026-10-03T18:03:00+05:30` (UTC: `2026-10-03T12:33:00Z`)  
**Operational Classification**: **PRODUCTION ACCEPTED — NORMAL OPERATIONS**  
**Governing Authority**: System Lead (`RAMAMURTHY B S`) & Managing Director (`ANANDA. S`)  
**Application Release**: `v2.4.0-prod` (Fastify 5.2.1 + Node.js 24.13.0 + React 19)  
**Database Core**: PostgreSQL 16 Enterprise Multitenant + Row-Level Security (`FORCE RLS`)  

---

## 1. PURPOSE & APPLICABILITY

This policy establishes the mandatory operating rules, change control procedures, and architectural constraints governing **Trufocus Studio ERP** in live production. Having passed Technical Clearance, Executive Authorization, Pre-Cutover Verification, Controlled Cutover, Hypercare Observation, and Operational Acceptance, the system is classified as a **Controlled Live Production System**.

This policy applies universally to all engineering staff, DevOps personnel, database administrators, system architects, and executive stakeholders.

---

## 2. THE 15 CARDINAL PRODUCTION RULES

The following fifteen rules are absolute operational mandates. Zero deviations are permitted without formal dual-signoff from the System Lead and Managing Director:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   THE 15 CARDINAL PRODUCTION RULES                    │
├────────────────────────────────────────────────────────────────────────┤
│ 1.  No schema changes without an approved change ticket.               │
│ 2.  No data migrations without an approved migration plan.             │
│ 3.  No authentication architecture changes without security review.   │
│ 4.  No RLS changes without tenant-isolation testing.                   │
│ 5.  No financial logic/schema changes without integrity verification.  │
│ 6.  No DNS changes without change authorization.                       │
│ 7.  No deletion/disabling of legacy CRM without explicit authorization.│
│ 8.  No automatic production rollback.                                  │
│ 9.  No silent production fixes.                                        │
│ 10. No feature deployment without tests and rollback planning.         │
│ 11. Preserve production audit logs (tamper-evident & append-only).     │
│ 12. Preserve financial immutability (triggers active).                 │
│ 13. Preserve tenant isolation (zero cross-tenant data leakage).        │
│ 14. Preserve canonical historical baseline (₹4,90,620 / ₹0.00 var).    │
│ 15. Keep WAL-G-PROD-001 OPEN until independently verified.             │
└────────────────────────────────────────────────────────────────────────┘
```

### Detailed Invariant Specifications:

1. **Rule 1 — Database Schema Discipline**: Direct SQL DDL operations (`ALTER TABLE`, `DROP COLUMN`, `ADD CONSTRAINT`) on live production databases are strictly prohibited. Every schema modification must be versioned in sequential migration scripts (`0000X_*.sql`), validated on staging, and approved via Change Ticket.
2. **Rule 2 — Data Migration Governance**: Bulk updates, ETL transforms, or record patching must be governed by an approved migration plan detailing batch sizes, transaction boundaries, rollback scripts, and pre/post verification checksums.
3. **Rule 3 — Authentication Architecture Integrity**: The Argon2id memory-hard password hashing ($m=65536, t=3, p=4$), short-lived JWT (15 min), Rotating Refresh Token (RTR) engine, and HttpOnly secure cookie architecture must remain intact. Any alteration requires an independent cryptographic and security architecture review.
4. **Rule 4 — Row-Level Security (RLS) Isolation**: `ALTER TABLE ... FORCE ROW LEVEL SECURITY` must remain active on all 34 tenant-scoped tables. Any policy edit must pass automated cross-tenant leak test suites (verifying Tenant A cannot read or write Tenant B data).
5. **Rule 5 — Financial Engine Integrity**: Invoicing, payment collection, and general ledger double-entry debit/credit mechanics must remain cryptographically and mathematically balanced. Any financial calculation change requires regression verification against the canonical baseline.
6. **Rule 6 — Edge DNS & Gateway Control**: DNS records (`crm.trufocus.photos`, `api.trufocus.photos`, Cloudflare Pages routing) must not be pointed to alternate endpoints without change authorization and verified SSL/WAF configurations.
7. **Rule 7 — Legacy CRM Preservation**: The legacy Firebase CRM at `trufocus-photos.web.app` and its Firestore backing store must remain operational and intact as the approved emergency fallback system. Zero writeback and zero record deletion are enforced.
8. **Rule 8 — Prohibition of Automatic Rollbacks**: Automated monitors and alarms may alert or throttle traffic, but must **never** trigger an automatic production rollback without human executive assessment.
9. **Rule 9 — Prohibition of Silent Production Fixes**: Live server SSH/terminal edits, hot-patching files in place, or manual database row updates without recorded change tickets are grounds for immediate incident escalation.
10. **Rule 10 — Feature Deployment Rigor**: Every production release requires 100% automated test pass evidence, staging environment validation, pre-allocated deployment windows, and an executable step-by-step rollback runbook.
11. **Rule 11 — Audit Log Preservation**: System audit logs (`audit_logs` table and Fastify structured access logs) are append-only. No deletion, truncation, or log rewriting is permitted. Retention period: minimum 7 years for compliance.
12. **Rule 12 — Double-Entry Ledger Immutability**: Posted transactions, invoice items, and ledger entries are immutable. Database triggers (`FinancialImmutabilityError`) must remain enforced to prevent `UPDATE` or `DELETE` operations on settled transactions. Adjustments require compensatory reversal entries.
13. **Rule 13 — Strict Multi-Tenant Isolation**: Zero cross-tenant data leakage is permitted under any load, query, or failure scenario. The application must enforce `tenant_id` context binding on every database query and object storage request.
14. **Rule 14 — Canonical Historical Baseline Invariant**: The authoritative historical migration baseline remains frozen:
    - **Total Invoiced**: `₹4,90,620.00`
    - **Total Collected**: `₹1,44,000.00`
    - **Total Outstanding**: `₹3,46,620.00`
    - **Financial Discrepancy / Variance**: `₹0.00`
    - Any divergence from this baseline constitutes a Critical Severity 1 incident.
15. **Rule 15 — WAL-G Governance Tracking**: Remediation action item `WAL-G-PROD-001` must remain recorded as **`OPEN`** and continuous live cloud archival as **`NOT VERIFIED`** until genuine multi-node physical cloud database streaming is independently verified.

---

## 3. MANDATORY PRODUCTION CHANGE MANAGEMENT WORKFLOW

Every proposed change to production infrastructure, code, database, or configuration must proceed through the formal 6-stage lifecycle:

```
[1. Proposal & Change Ticket] ──► [2. Risk & Impact Assessment]
                                            │
                                            ▼
[4. Executive Approval]        ◄── [3. Staging Validation & Testing]
        │
        ▼
[5. Controlled Production Deployment] ──► [6. Post-Deployment Verification]
                                                    │
                                     ┌──────────────┴──────────────┐
                                     ▼                             ▼
                              Validation PASS               Validation FAIL
                           [Close Change Ticket]        [Execute Rollback Plan]
```

### 3.1 Standard Change Ticket Specification
Every change ticket must include the following mandatory sections:

```markdown
### PRODUCTION CHANGE TICKET: CHG-YYYYMMDD-XXX
- **Change ID**: CHG-2026XXXX-001
- **Title**: Brief descriptive title of change
- **Author / Requester**: Name & Role
- **Reason & Business Justification**: Why this change is necessary
- **Scope & Affected Modules**: Specific code files, DB tables, or infrastructure components
- **Risk Assessment**: Level (Low / Medium / High / Critical) and failure mode analysis
- **Test Evidence**: Staging automated test report link / execution output (100% pass)
- **Rollback Plan**: Step-by-step procedure to reverse change within target RTO (< 15 min)
- **Approval Sign-Off**: System Lead & Managing Director authorization signatures
- **Deployment Window**: Scheduled timestamp (e.g. Off-peak 02:00-04:00 IST)
- **Post-Deployment Validation**: Verification checklist and probe results
```

### 3.2 Emergency Hotfix Procedure
For Critical security patches (e.g. zero-day vulnerabilities) or major availability outages:
1. Verbal or instant messaging authorization may be given jointly by System Lead and Managing Director.
2. The hotfix must be deployed via git-tagged commit with pre-deployment automated sanity smoke tests.
3. Full retrospective Change Ticket documentation, staging test evidence, and post-mortem logs must be filed within **4 hours** of deployment.

---

## 4. OPEN INFRASTRUCTURE TRACKING: WAL-G-PROD-001

The disaster recovery posture is governed by the following strict classification:

```
================================================================================
A. Cold Encrypted Database Restore:            VERIFIED (Phase 6A / 20 DR Tests Pass)
B. Simulated / Instrumented WAL Replay:        VERIFIED (0s Snapshot RPO / 0.44s RTO)
C. Continuous Live Production WAL-G Archival:  NOT VERIFIED (Requires Cloud Host Cluster)
================================================================================
```

### Active Tracking Record:
- **Action Item**: `WAL-G-PROD-001`
- **Title**: Continuous Production WAL-G Archival Validation
- **Current Status**: **`OPEN`**
- **Prerequisite Requirements for Closure**:
  1. Deployment of physical multi-node PostgreSQL 16 cluster on dedicated cloud hosting.
  2. Installation and daemonization of `wal-g` WAL shipping process to Cloudflare R2 / AWS S3.
  3. Continuous archive health telemetry running for $\ge 72\text{ hours}$ without LSN sequence gaps.
  4. Physical Point-In-Time-Recovery (PITR) drill restoring the production cluster to a target transaction timestamp within an RTO $< 30\text{ minutes}$ and RPO $< 60\text{ seconds}$.
  5. Independent validation report approved by System Lead.

---

## 5. OPERATIONAL MONITORING & INCIDENT TRIAGE

Normal production operations must be monitored against the established 20-metric baseline. Any threshold breach initiates standardized incident response:

| Severity Level | Response SLA | Primary Responder | Executive Escalation | Evidence Requirements |
| :--- | :---: | :--- | :--- | :--- |
| **CRITICAL** (P1) | **$\le 5\text{ min}$** | DevOps Lead + Backend Lead | Managing Director & System Lead | Core dump, DB frozen snapshot, WAF logs, audit trace |
| **HIGH** (P2) | **$\le 15\text{ min}$** | On-Call Backend Engineer | System Lead | API error trace, request IDs, payment gateway logs |
| **MEDIUM** (P3) | **$\le 2\text{ hours}$** | Assigned Module Engineer | Engineering Lead | Queue metrics, error logs, transaction IDs |
| **LOW** (P4) | **Next Sprint** | Engineering Backlog | Module Lead | UI screenshots, browser console logs |

---

## 6. POLICY ENFORCEMENT & SIGN-OFF

This policy is active immediately and remains in effect indefinitely throughout the operational lifecycle of **Trufocus Studio ERP**. Any violation of these operational rules will trigger an immediate architectural audit.

```
================================================================================
CURRENT AUTHORITATIVE STATE:
TECHNICAL CLEARANCE: VERIFIED
HUMAN AUTHORIZATION: APPROVED
PRODUCTION CUTOVER: EXECUTED
POST-CUTOVER VALIDATION: PASS
PRODUCTION HYPERCARE: COMPLETED
FINAL OPERATIONAL CLASSIFICATION: PRODUCTION ACCEPTED — NORMAL OPERATIONS
CONTINUOUS LIVE WAL-G: NOT VERIFIED (WAL-G-PROD-001 OPEN)
================================================================================
```

---

**Policy Architect**: Principal Enterprise SaaS Architect  
**Approved By**:  
- **System Lead**: `RAMAMURTHY B S`  
- **Managing Director**: `ANANDA. S`  
**Effective Date**: `2026-10-03`
