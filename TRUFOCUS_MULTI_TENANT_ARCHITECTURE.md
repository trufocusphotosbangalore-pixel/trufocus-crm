# TRUFOCUS STUDIO ERP — MULTI-TENANT SAAS ARCHITECTURE
**Document Reference:** TRUFOCUS-MT-2026-v2.0  
**Version:** 2.1.0 (Production Master — Post-Review V2)  
**Status:** PROPOSED & AWAITING ARCHITECTURAL SIGN-OFF  
**Architect:** Antigravity Senior Cloud & Multi-Tenant Architecture Council  

---

## 1. MULTI-TENANCY PATTERN EVALUATION

To transform Trufocus CRM from a single-studio internal tool into a scalable SaaS platform capable of powering Trufocus.photos and hundreds of independent photography studios, three architectural tenancy models were evaluated:

| Tenancy Model | Data Isolation | Operational Complexity | Cost Efficiency | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **1. Database-Per-Tenant** | Maximum (separate PG database per studio) | Very High (hundreds of connection pools, migrations must run N times) | Poor (idle DB instances consume resources) | **Rejected** (Overhead unmanageable for small studios) |
| **2. Schema-Per-Tenant** | High (separate PostgreSQL schema per studio) | Medium (connection pooling shared, but DDL migrations complex) | Moderate | **Rejected** (Schema explosion causes slow migration rollouts) |
| **3. Shared Database with Row-Level Isolation (RLS)** | **Enterprise-Grade** (Cryptographic & engine-level RLS policies) | **Low** (Single database cluster, single schema migration) | **Optimal** (Maximizes connection pooling and server density) | **SELECTED & MANDATED** |

---

## 2. MULTI-TENANT HIERARCHY & BOUNDARIES

```mermaid
flowchart TD
    subgraph PlatformScope ["Platform Tier (Super Admin)"]
        Platform["Trufocus SaaS Platform
- Global Tenant Provisioning
- Global Billing & Subscription Status
- Platform Health & Audit Monitoring"]
    end

    subgraph TenantScope ["Tenant / Organization Tier (Tenant Owner / Admin)"]
        TenantA["Tenant: Trufocus Photography Studio
(Slug: trufocus-blr | ID: 9b1deb4d...)"]
        TenantB["Tenant: Studio Pixel Dreams
(Slug: pixel-dreams | ID: 4a2f8c1e...)"]
    end

    subgraph OrgResourcesA ["Tenant A Isolated Resources"]
        UsersA["Studio Users & Staff"]
        CustomersA["Customer Directory"]
        OrdersA["Work Orders & Workflow"]
        InvoicesA["Invoices & Ledger"]
        PortalsA["Customer Portals"]
        StorageA["R2 Storage: /tenants/9b1deb4d/..."]
    end

    subgraph OrgResourcesB ["Tenant B Isolated Resources"]
        UsersB["Studio Users & Staff"]
        CustomersB["Customer Directory"]
        OrdersB["Work Orders & Workflow"]
        InvoicesB["Invoices & Ledger"]
        PortalsB["Customer Portals"]
        StorageB["R2 Storage: /tenants/4a2f8c1e/..."]
    end

    Platform --> TenantA
    Platform --> TenantB
    TenantA --> OrgResourcesA
    TenantB --> OrgResourcesB
```

---

## 3. TENANT CONTEXT RESOLUTION & DEFENSE-IN-DEPTH

The application enforces a **4-Layer Defense-in-Depth Model** to mathematically eliminate cross-tenant data leakage.

```mermaid
sequenceDiagram
    autonumber
    actor Client as Browser User
    participant Edge as Edge / Cloudflare
    participant Fastify as Fastify API Server
    participant Context as TenantContext Middleware
    participant PG as PostgreSQL (RLS Engine)

    Client->>Edge: HTTPS Request (Host: trufocus.photos OR Header: X-Tenant-Slug)
    Edge->>Fastify: Ingress Request + Client TLS Context
    Fastify->>Context: Execute preHandler hook
    Context->>Context: Resolve tenant via Subdomain / JWT claim
    Context->>PG: Acquire Connection from Pool
    Context->>PG: SET LOCAL app.current_tenant_id = '9b1deb4d-...'
    Context->>PG: SET LOCAL app.is_super_admin = 'false'
    Fastify->>PG: Execute Domain Query: SELECT * FROM work_orders WHERE status = 'booked'
    Note over PG: PostgreSQL RLS Engine intercepts query:<br/>Applies: WHERE tenant_id = current_tenant_id()
    PG-->>Fastify: Returns strictly Tenant A records
    Fastify-->>Client: Returns JSON payload
```

### 3.1 Defense-in-Depth Breakdown

1. **Layer 1: Hostname & Ingress Resolution**:
   - The edge router extracts the tenant identifier from the subdomain (e.g. `trufocus.app.com` -> slug `trufocus`) or custom CNAME mapping (`crm.trufocus.photos` -> tenant record).
2. **Layer 2: JWT Claim Verification**:
   - For authenticated staff, the validated JWT contains an immutable `tenantId` claim. The server validates that the session matches the tenant of the requested endpoint.
3. **Layer 3: Application Domain Validation**:
   - All backend Fastify service functions enforce `WHERE tenant_id = context.tenantId` on all SQL queries and Zod schemas.
4. **Layer 4: PostgreSQL Engine-Level Row Level Security (RLS)**:
   - Even in the event of an application code bug or an unparameterized query, the PostgreSQL RLS policy filters out all records belonging to other tenants. **Cross-tenant data leakage is physically impossible at the database engine level**.

---

## 4. TENANT LIFECYCLE MANAGEMENT

### 4.1 Tenant Provisioning Workflow
1. Super Admin issues `POST /api/v1/tenants` with studio parameters (`name`, `slug`, `owner_email`, `phone`, `storage_quota_gb`).
2. An ACID transaction in PostgreSQL:
   - Inserts row into `tenants` table.
   - Generates default studio master settings (GST rates, standard quotation terms, default deliverable workflow templates: *Candid Photos, Traditional Video, Teaser Film, Wedding Album*).
   - Inserts initial `users` record with role `tenant_owner` and temporary activation credentials.
   - Initializes Cloudflare R2 bucket directory structure (`/tenants/{tenant_id}/`).
   - Dispatches studio onboarding email with activation link.

### 4.2 Storage Quota Management & Enforcement
- Every tenant record contains `storage_quota_bytes` (default: 10 GB) and `storage_used_bytes`.
- Whenever a file upload is confirmed via `POST /api/v1/storage/confirm`:
  ```sql
  UPDATE tenants 
  SET storage_used_bytes = storage_used_bytes + :fileSizeBytes 
  WHERE id = :tenantId AND (storage_used_bytes + :fileSizeBytes) <= storage_quota_bytes;
  ```
- If the tenant exceeds their quota, the API rejects presigned upload requests with HTTP 402 / 413, preventing runaway cloud storage billing.

### 4.3 Tenant Suspension & Offboarding
- If a tenant account is suspended (`status = 'suspended'`), the `tenantContext` middleware immediately halts all inbound requests with HTTP 403 `TENANT_SUSPENDED`.
- All active user sessions associated with the tenant are invalidated in the `sessions` table.
- Data export tooling enables full JSON/CSV export of all customer, work order, and ledger data before tenant archiving.

---

## 5. CUSTOMER PORTAL MULTI-TENANCY ISOLATION

The public-facing Customer Portal allows brides, grooms, and commercial clients to review contracts, make advance payments, and download deliverables without logging into the studio backend.

### 5.1 Portal Security Design
1. **Cryptographic One-Time Access Tokens**:
   - Portal access tokens are 256-bit cryptographically secure strings:
     ```typescript
     const rawToken = crypto.randomBytes(32).toString('hex');
     const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
     ```
   - Only `tokenHash` is stored in the `customer_portals` table.
   - Guessable timestamps (e.g. `wo-1790939146435`) are strictly forbidden.
2. **Strict Single-Order Binding**:
   - The portal endpoint (`GET /api/v1/portal/:token`) resolves the token hash to a single `customer_portals` record.
   - The response payload returns *only* that specific work order, its itemized invoice, and its deliverables.
   - The portal user has zero access to other customers or other work orders within the studio.
3. **Legal Contract Signature Audit Trail**:
   - When a customer accepts a contract via canvas signature, the backend captures:
     - Signer's full legal name.
     - Exact timestamp (`TIMESTAMPTZ`).
     - Client IP address (`req.ip`) and User-Agent header.
     - Signature image uploaded to R2 (`/tenants/{tenant_id}/contracts/{order_id}/sig.png`).
   - The status is locked to `signed`, making the contract tamper-evident.


---

## 6. EXPLICIT ROLE TAXONOMY & ACCESS BOUNDARIES

```
PLATFORM
  ↓
ORGANIZATION / TENANT
  ↓
USERS
  ↓
TENANT BUSINESS DATA
```

The platform defines six explicit identity tiers with strictly non-overlapping access envelopes:

| Role Identifier | Architectural Scope | Data Access Boundary | Allowed Capabilities | Forbidden Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **1. Platform Super Admin** | Global Platform | Global Cross-Tenant (with audit log) | Tenant provisioning, subscription plan management, platform health metrics, emergency disaster recovery | Daily operational studio work, viewing client raw gallery proofs without explicit consent |
| **2. Tenant Owner** | Single Organization | Entire Organization (All Tables) | Studio business profile, banking details, full staff administration, pricing, financial ledger, contract terms | Accessing ANY record of any other tenant |
| **3. Tenant Admin** | Single Organization | Operational & Financial (No Ownership) | Managing work orders, staff assignments, direct sales, client billing, gear catalog, quotation templates | Modifying studio legal registration, deleting tenant, modifying platform subscription |
| **4. Tenant Manager** | Single Organization | Operational & Shoot Workflows | Work order scheduling, lead assignments, event conflict resolution, equipment checkout, workflow tracking | Accessing raw accounting ledger, modifying tax rates, viewing staff payout totals |
| **5. Tenant Staff** | Single Organization | Assigned Events & Deliverables Only | Viewing assigned shoots, updating deliverable progress (editing/color-grading), submitting gear check-in | Accessing studio invoices, viewing unassigned client contact details, financial views |
| **6. Customer Portal User**| Single Work Order | Specific Order & Contract Only | Viewing contracted package, signing digital agreement, paying invoice via Razorpay, downloading deliverables | Accessing CRM, viewing other orders, viewing staff assignments, internal notes |

---

## 7. ZERO-TRUST TENANT RESOLUTION & CONTEXT SWITCHING

### 7.1 Absolute Trust Boundary Mandate
- **The frontend client is completely untrusted**.
- Any `tenant_id` or `organization_id` supplied in the request body, URL query parameter, or header is **IGNORED** for authorization.
- The backend derives the authoritative `tenant_id` exclusively from:
  1. The authenticated user ID extracted from the cryptographically verified JWT / Session Cookie.
  2. The verified `users.tenant_id` database association.
- For public Customer Portal requests, the `tenant_id` is derived strictly from the verified 256-bit `customer_portals.access_token_hash`.

### 7.2 Multi-Organization Membership & Tenant Switching
If a creative professional works across multiple independent studios on Trufocus ERP:
1. The user's account has distinct membership records linked to each tenant.
2. Tenant switching requires an explicit endpoint call: `POST /api/v1/auth/switch-tenant` with `target_tenant_id`.
3. The server queries the database to confirm verified active membership in `target_tenant_id`.
4. If verified, a fresh session and rotated JWT are issued with the new `tenantId` claim.
5. If unverified, the request is rejected with HTTP 403 `UNAUTHORIZED_TENANT_ACCESS`.

### 7.3 Super Admin Impersonation & Audit Protocol
When a Platform Super Admin inspects a tenant for customer support:
- Must execute `POST /api/v1/platform/impersonate-tenant` with justification reason.
- An immutable record is created in `audit_logs` capturing: Super Admin ID, Target Tenant ID, Reason, Client IP, and Timestamp.
- The database sets session variable: `SET LOCAL app.is_super_admin = 'true'`.

---

## 8. AUTOMATED CROSS-TENANT SECURITY TEST SUITE

The continuous integration pipeline executes mandatory cross-tenant boundary verification tests before any deployment:

| Test ID | Scenario | Execution Method | Expected Result | Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-TEST-01** | Tenant A user queries Tenant A data | `GET /api/v1/work-orders` (Auth: Tenant A) | **ALLOW** | Returns 200 OK with Tenant A records only |
| **SEC-TEST-02** | Tenant A user queries Tenant B data | `GET /api/v1/work-orders/:tenant_b_order_id` | **DENY** | Returns 404 Not Found (or 403 Forbidden) |
| **SEC-TEST-03** | Tenant A user tampers `tenant_id` in body | `POST /api/v1/customers` with `tenant_id: Tenant_B` | **DENY** | Backend overrides or rejects; record saved strictly in Tenant A |
| **SEC-TEST-04** | Tenant A user changes URL ID to Tenant B | `PATCH /api/v1/invoices/:tenant_b_invoice_id` | **DENY** | Returns 404/403; zero mutation in Tenant B |
| **SEC-TEST-05** | Direct SQL injection / API manipulation | Bypass Fastify context via raw connection | **DENY** | PostgreSQL RLS policy filters out all foreign rows |
