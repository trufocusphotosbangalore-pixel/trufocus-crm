# TRUFOCUS STUDIO ERP — TARGET ARCHITECTURE SPECIFICATION
**Document Reference:** TRUFOCUS-ARCH-2026-v2.0  
**Version:** 2.1.0 (Production Master — Post-Review V2)  
**Status:** PROPOSED & AWAITING ARCHITECTURAL SIGN-OFF  
**Architect:** Antigravity Senior Architecture, Backend, Database, Security & DevOps Council  
**Classification:** ENTERPRISE MULTI-TENANT SAAS ERP SYSTEM  

---

## 1. EXECUTIVE ARCHITECTURAL VISION

Trufocus CRM is undergoing a complete architectural transformation from a fragile, client-heavy single-page prototype into an enterprise-grade, multi-tenant Software-as-a-Service (SaaS) Studio ERP platform.

### Core Architectural Mandates:
1. **Zero Client Authority**: The browser is strictly a presentation and interaction layer. No business logic, authorization decision, financial calculation, or direct database mutation is executed by or trusted from the client.
2. **Strict Multi-Tenancy**: The platform supports multiple independent photography studios, creative agencies, and production houses with cryptographic data isolation at both the application API layer and the PostgreSQL database Row Level Security (RLS) layer.
3. **Persistent Relational Integrity**: All business data (Customers, Enquiries, Quotations, Work Orders, Events, Invoices, Payments, Ledger Entries, Equipment, and Deliverables) is fully normalized in a ACID-compliant PostgreSQL database. Monolithic document arrays and browser LocalStorage dependencies are completely eliminated.
4. **Authoritative Cloud Object Storage**: Binary assets, high-resolution contracts, client proofs, and deliverables are stored in S3-compatible cloud object storage (Cloudflare R2 / AWS S3 / Supabase Storage) via short-lived, presigned upload and download URLs.
5. **Zero Secret Exposure & Strict Token Security**: All secrets, service keys, and webhook signing tokens reside exclusively in server-side environment variables. Authentication employs cryptographically signed JWT access tokens (15-minute lifespan) paired with rotated, server-stored refresh tokens delivered strictly via `HttpOnly; Secure; SameSite=Strict` cookies.

---

## 2. CURRENT VS TARGET ARCHITECTURE COMPARISON

### 2.1 Current Vulnerable Architecture (As Audited)

```mermaid
flowchart TD
    subgraph ClientBrowser ["Vulnerable Client Browser (Zero Backend)"]
        UI["React 19 SPA"]
        LS["Browser LocalStorage
- Direct Invoices
- Base64 Files
- App Settings
- Fallback Sessions"]
        ClientAuth["Client-Side JWT Minting
(Exposed HMAC Secret)"]
        FakeClient["src/services/supabase/client.ts
(Handwritten Firestore Adapter)"]
    end

    subgraph FirebaseCloud ["Google Firebase Infrastructure"]
        Firestore["Cloud Firestore Database
- work_orders/main (Single 1MB Array)
- enquiries/main (Single Array)
- finance_payments/main (Single Array)"]
    end

    subgraph External ["External Third Parties"]
        NetlifyAI["Netlify Serverless Function (OpenAI Proxy Only)"]
        RazorpaySim["Razorpay Script (Client-only callback)"]
    end

    UI --> LS
    UI --> ClientAuth
    UI --> FakeClient
    FakeClient -->|Direct SDK Writes (No Server Validation)| Firestore
    UI -.-> NetlifyAI
    UI -.-> RazorpaySim
```

*Flaws: Direct browser writes, monolithic arrays, Base64 file storage in browser, mock JWTs, hardcoded credentials, zero test coverage, unverified payments.*

---

### 2.2 Target Enterprise SaaS Architecture

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Presentation Tier (Zero Trust)"]
        WebClient["React 19 + TypeScript + Vite + Tailwind
- Pure UI Presentation
- TanStack Query (Server State Cache)
- Zod Schema Client Validation
- Responsive Desktop & Mobile Views"]
        PortalClient["Customer Portal (Public Client Access)
- Token-based One-Time Access
- Digital Contract Signing Canvas
- Razorpay Embedded Checkout"]
    end

    subgraph GatewayTier ["Edge Gateway & Ingress Security"]
        Cloudflare["Cloudflare Edge Network / Reverse Proxy
- Global CDN & Anycast DNS
- WAF & DDoS Shielding
- SSL/TLS Termination
- Strict Security Headers (CSP, HSTS, X-Frame)"]
    end

    subgraph BackendTier ["Authoritative Backend Application Cluster (Node.js + Fastify + TypeScript)"]
        APIServer["Fastify API Engine (Cluster / Containerized)
- Global Rate Limiter & Helmet
- Tenant Context Resolver Middleware
- JWT Authentication & Session Verifier
- RBAC Permission Enforcement Guard
- Zod Request/Response Validator
- Structured JSON Logger (Pino)
- Audit Log Interceptor"]
        
        subgraph DomainServices ["Domain Service Layer"]
            AuthService["Auth & Session Service"]
            TenantService["Tenant Management Service"]
            CustomerService["Customer CRM Service"]
            OrderService["Work Order & Workflow Engine"]
            FinanceService["Invoicing, Payments & Ledger Service"]
            StorageService["Cloud Storage Presigned URL Broker"]
            NotifService["Notification Dispatcher (WhatsApp / Email)"]
        end

        WorkerQueue["Background Asynchronous Worker (BullMQ + Redis)
- Webhook Processing (Razorpay)
- PDF Document Generation (Puppeteer)
- Image Thumbnail Processing
- Scheduled Session & Quota Cleanup"]
    end

    subgraph PersistenceTier ["Data & Storage Tier"]
        Postgres["PostgreSQL 16 Enterprise Cluster (Supabase / Managed PG)
- Fully Normalized 3NF Relational Schema
- Row Level Security (RLS) Enforced per Tenant
- B-tree & GIN Composite Indexes
- Transactional ACID Ledger
- Point-in-Time Recovery (PITR Backups)"]
        Redis["Redis Cache & Pub/Sub
- Session Revocation Blocklist
- API Rate Limiting Buckets
- Background Job Queue Storage"]
        ObjectStorage["Cloud Object Storage (Cloudflare R2 / AWS S3 / Supabase Storage)
- Encrypted at Rest (AES-256)
- Strict Private Bucket Policy
- Presigned Upload/Download Operations
- Per-Tenant Storage Quota Isolation"]
    end

    subgraph ExternalTier ["External Production Providers"]
        RazorpayGateway["Razorpay Payments Gateway
- Server-side Order Creation
- Cryptographic Webhook Signing"]
        WhatsAppAPI["Meta WhatsApp Cloud API
- Official Transactional Messages"]
        EmailGateway["Resend / AWS SES
- Invoices & Contract Notifications"]
        OpenAIAPI["OpenAI API
- Studio Marketing & Workflow AI Helper"]
    end

    WebClient -->|HTTPS REST API / JSON| Cloudflare
    PortalClient -->|HTTPS REST API / JSON| Cloudflare
    Cloudflare --> APIServer

    APIServer --> DomainServices
    DomainServices --> WorkerQueue
    DomainServices --> Postgres
    DomainServices --> Redis
    DomainServices --> ObjectStorage

    WorkerQueue --> ExternalTier
    DomainServices --> ExternalTier
    RazorpayGateway -->|Signed Webhook Callbacks| APIServer
```

---

## 3. ARCHITECTURAL LAYERS & SYSTEM RESPONSIBILITIES

### 3.1 Client Presentation Layer (Frontend)
- **Technology Stack**: React 19, TypeScript 6.0, Vite 8.2, Tailwind CSS 4.3, React Router v7.
- **Responsibilities**:
  - Stateless UI rendering and client-side form interaction.
  - Client-side validation using **Zod** schemas shared with or mirroring the backend.
  - Server state caching and optimistic updates via **TanStack React Query v5** (replacing manual `useEffect` fetch loops).
  - Cookie transmission via `credentials: 'include'` on all API calls (Refresh token handled transparently by browser).
  - Short-lived Access Token stored in in-memory state (React Context), completely inaccessible to third-party scripts.
- **Zero-Storage Rule**: Absolute ban on writing business records, invoices, customer details, or binary files to `localStorage`, `sessionStorage`, or `IndexedDB`. Only non-sensitive UI preferences (e.g. collapsed sidebar state, UI theme toggle) are permitted in local storage.

### 3.2 Gateway & Edge Security Layer
- **Reverse Proxy**: Cloudflare / Caddy / Nginx.
- **Security Headers**:
  - `Content-Security-Policy: default-src 'self'; img-src 'self' data: https://*.r2.cloudflarestorage.com; script-src 'self';`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
- **Rate Limiting**: IP-based rate limiting on edge (100 req/min for standard endpoints, 5 req/min for `/auth/login` and `/portal/sign`).

### 3.3 Authoritative Backend Application Server
- **Technology Stack**: Node.js 22 LTS, Fastify v4 / Express v5, TypeScript.
- **Why Fastify**: 3x higher throughput than legacy Express, native schema-based JSON serialization, built-in plugin architecture, superior TypeScript integration, and robust lifecycle hooks (`onRequest`, `preValidation`, `preHandler`, `onSend`, `onError`).
- **Middleware & Pipeline**:
  1. `helmet`: Security header compliance.
  2. `cors`: Strictly configured to allowed studio origins.
  3. `rate-limit`: Redis-backed sliding window rate limiter.
  4. `authGuard`: Extracts JWT from `Authorization: Bearer <token>` or cookie; verifies signature, revocation, and expiration.
  5. `tenantContext`: Injects `tenant_id` into the execution context; establishes Postgres RLS context session variable (`SET LOCAL app.current_tenant_id = :tenantId`).
  6. `rbacGuard`: Validates user's role against endpoint's required permission bitmask.
  7. `validator`: Validates request payload against Zod schema; rejects malformed data before hitting domain logic.
  8. `auditInterceptor`: Emits structured audit record for all state-mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).

### 3.4 Relational Persistence Layer (PostgreSQL)
- **Engine**: PostgreSQL 16 (Hosted on Supabase or AWS RDS Aurora).
- **Relational Integrity**: Complete 3NF normalization. Every record has foreign key relationships, cascade protections (`ON DELETE RESTRICT` on financial entities), check constraints, and strict data typing.
- **Row Level Security (RLS)**: Enforced directly at the database engine level. Even if a backend query developer forgets a `WHERE tenant_id = ?` clause, PostgreSQL's RLS engine blocks cross-tenant leakage.

### 3.5 Cloud Object Storage Layer
- **Provider**: Cloudflare R2 / AWS S3 / Supabase Storage.
- **Pattern**: Direct-to-Cloud Presigned URL Architecture.
  1. Client sends metadata (`file_name`, `mime_type`, `size`, `category`) to `POST /api/v1/storage/presigned-upload`.
  2. Server verifies user permissions, validates MIME type against whitelist, and ensures tenant storage quota is not exceeded.
  3. Server generates a signed S3 `PUT` URL valid for 5 minutes and records a pending file record in PostgreSQL.
  4. Client uploads the raw binary file directly to S3/R2.
  5. Client calls `POST /api/v1/storage/confirm` to activate the file record.
  6. Deliverable downloads use presigned `GET` URLs with 15-minute expiration.

---

## 4. RESTFUL API ARCHITECTURE & ENDPOINT INVENTORY

All API routes follow strict RESTful resource conventions under the `/api/v1` prefix.

### 4.1 Endpoint Directory

| Method | Endpoint Path | Role Minimum | Description |
| :--- | :--- | :--- | :--- |
| **POST** | `/api/v1/auth/login` | Public | Authenticates user; returns access token + sets refresh cookie |
| **POST** | `/api/v1/auth/refresh` | Public | Rotates refresh token; returns fresh access token |
| **POST** | `/api/v1/auth/logout` | Public | Revokes refresh token in DB and clears cookie |
| **GET** | `/api/v1/auth/me` | Authenticated | Retrieves current user profile, tenant info, and permissions |
| **GET** | `/api/v1/tenants` | Super Admin | Lists all studios/tenants on platform |
| **POST** | `/api/v1/tenants` | Super Admin | Provisions new studio tenant with seed settings |
| **GET** | `/api/v1/tenants/current` | Tenant Admin | Retrieves current studio profile and usage stats |
| **PATCH** | `/api/v1/tenants/current` | Tenant Owner | Updates studio branding, address, tax details |
| **GET** | `/api/v1/users` | Tenant Admin | Lists staff members belonging to the tenant |
| **POST** | `/api/v1/users` | Tenant Admin | Invites/creates a new staff member with role |
| **PATCH** | `/api/v1/users/:id` | Tenant Admin | Updates staff role, active status, or details |
| **GET** | `/api/v1/customers` | Sales / Staff | Lists customers with search, pagination, and filter |
| **POST** | `/api/v1/customers` | Sales / Staff | Creates a standalone customer record |
| **GET** | `/api/v1/customers/:id` | Sales / Staff | Retrieves customer details, work order history, ledger |
| **PATCH** | `/api/v1/customers/:id` | Sales / Staff | Updates customer profile and contact details |
| **GET** | `/api/v1/enquiries` | Sales / Staff | Lists leads and enquiries with stage filters |
| **POST** | `/api/v1/enquiries` | Sales / Staff | Creates a new enquiry/lead |
| **POST** | `/api/v1/enquiries/:id/convert`| Sales / Staff | Converts enquiry to quotation or work order |
| **GET** | `/api/v1/quotations` | Sales / Staff | Lists quotations |
| **POST** | `/api/v1/quotations` | Sales / Staff | Generates quotation with itemized service pricing |
| **GET** | `/api/v1/quotations/:id/pdf` | Sales / Staff | Generates authoritative server-rendered PDF |
| **GET** | `/api/v1/work-orders` | Staff | Lists work orders with pagination, status, and search |
| **POST** | `/api/v1/work-orders` | Sales / Admin | Creates work order, schedules events, initializes ledger |
| **GET** | `/api/v1/work-orders/:id` | Staff | Retrieves complete order hierarchy (events, deliverables) |
| **PATCH** | `/api/v1/work-orders/:id` | Sales / Admin | Updates work order parameters |
| **POST** | `/api/v1/work-orders/:id/archive`| Admin | Archives work order (soft-delete flag) |
| **GET** | `/api/v1/events` | Staff | Lists calendar events with date range and staff filter |
| **POST** | `/api/v1/events/check-conflict`| Staff | Checks studio room / gear / staff booking collisions |
| **GET** | `/api/v1/invoices` | Accountant / Admin| Lists invoices (work order and direct sales) |
| **POST** | `/api/v1/invoices` | Accountant / Admin| Creates direct sales or milestone invoice |
| **GET** | `/api/v1/invoices/:id/pdf` | Accountant / Admin| Downloads official GST-compliant tax invoice PDF |
| **POST** | `/api/v1/payments/create-order`| Sales / Admin | Initializes server-verified Razorpay order ID |
| **POST** | `/api/v1/payments/verify` | Sales / Admin | Verifies Razorpay HMAC signature & records payment |
| **POST** | `/api/v1/payments/webhook` | External | Cryptographically verified Razorpay async webhook |
| **GET** | `/api/v1/ledger` | Accountant / Admin| Retrieves double-entry financial ledger journal |
| **GET** | `/api/v1/equipment` | Staff | Lists gear inventory and maintenance status |
| **POST** | `/api/v1/equipment` | Admin / Lead | Adds equipment item to catalog |
| **POST** | `/api/v1/equipment/assign` | Lead / Admin | Assigns camera/lens to photographer for event |
| **GET** | `/api/v1/portal/:token` | Public (Client) | Retrieves client portal data (contract, invoices) |
| **POST** | `/api/v1/portal/:token/sign`| Public (Client) | Records legal contract signature with IP audit |
| **POST** | `/api/v1/storage/presigned-upload`| Authenticated | Generates presigned S3 upload URL |
| **POST** | `/api/v1/storage/confirm` | Authenticated | Confirms upload completion and registers asset |
| **GET** | `/api/v1/audit-logs` | Tenant Owner | Retrieves immutable system audit trail |

---

## 5. AUTHENTICATION & SESSION ARCHITECTURE

### 5.1 Cryptographic Password Security
- Passwords hashed using **Argon2id** (memory cost: 65,536 KiB, iterations: 3, parallelism: 4).
- Plaintext passwords, fallback arrays, and demo credentials completely removed from all source code.

### 5.2 Token Lifecycle & Session Persistence
1. **Access Token**:
   - Format: Standard signed JWT.
   - Payload: `{ sub: userId, tenantId: tenantId, role: role, exp: epoch + 900 }` (15 minutes).
   - In-memory storage: Kept strictly in React Context memory. Never written to `localStorage`.
2. **Refresh Token**:
   - Format: Cryptographically secure 256-bit random string generated via `crypto.randomBytes(32)`.
   - Stored in PostgreSQL `sessions` table as an SHA-256 hash along with `user_id`, `tenant_id`, `ip_address`, `user_agent`, and `expires_at` (7 days).
   - Delivery: Sent to browser exclusively via HTTP response header:
     ```http
     Set-Cookie: trufocus_refresh=<token>; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Strict; Max-Age=604800
     ```
   - **True HttpOnly Guarantee**: Issued by backend server headers, making it impossible for client-side JavaScript or malicious extensions to access or exfiltrate the token.
3. **Silent Session Restoration**:
   - On page refresh, React app initializes and immediately calls `POST /api/v1/auth/refresh`.
   - Browser automatically attaches the `trufocus_refresh` cookie.
   - Server verifies the hash in `sessions` table, rotates the refresh token (issuing a new cookie), and returns a fresh access token + user profile.
   - User experiences zero logout interruptions across refreshes, tab closures, or deep links.
4. **Revocation & Multi-Tab Logout**:
   - Explicit logout triggers `POST /api/v1/auth/logout`, which marks the session revoked in PostgreSQL and clears the cookie.
   - A BroadcastChannel API / window storage ping notifies other open tabs to immediately clear in-memory state and redirect to `/login`.

---

## 6. AUTHORIZATION & ROLE-BASED ACCESS CONTROL (RBAC)

### 6.1 Role Hierarchy
1. **Super Admin**: Platform operator; manages tenants, platform billing, global system health.
2. **Tenant Owner**: Studio owner; full administrative, financial, and deletion rights over their studio.
3. **Tenant Admin**: Studio manager; can manage staff, settings, equipment, work orders, and billing.
4. **Sales Manager**: Can create/edit enquiries, quotations, customers, and work orders.
5. **Lead Photographer**: Can view orders, assign staff/equipment, manage shoot workflows.
6. **Photographer / Videographer**: Can view assigned events, log gear status, view shoot shot-lists.
7. **Video Editor**: Can view assigned post-production tasks, upload draft deliverables, update edit status.
8. **Accountant**: Full access to invoices, payments, receipts, ledger, and financial reports.
9. **Client (Portal User)**: External customer with single-order portal token access.

### 6.2 Permission Matrix

| Module / Action | Super Admin | Tenant Owner | Tenant Admin | Sales Mgr | Lead Photo | Photo / Video | Editor | Accountant | Client |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Manage Tenants | **YES** | NO | NO | NO | NO | NO | NO | NO | NO |
| Manage Studio Settings| NO | **YES** | **YES** | NO | NO | NO | NO | NO | NO |
| Staff Management | NO | **YES** | **YES** | NO | NO | NO | NO | NO | NO |
| View Financial Ledger | NO | **YES** | **YES** | NO | NO | NO | NO | **YES** | NO |
| Create / Edit Invoices| NO | **YES** | **YES** | **YES** | NO | NO | NO | **YES** | NO |
| Create Work Orders | NO | **YES** | **YES** | **YES** | NO | NO | NO | NO | NO |
| View Work Orders | NO | **YES** | **YES** | **YES** | **YES** | Assigned | Assigned| **YES** | NO |
| Assign Gear & Staff | NO | **YES** | **YES** | NO | **YES** | NO | NO | NO | NO |
| Update Workflow Stage | NO | **YES** | **YES** | NO | **YES** | Assigned | Assigned| NO | NO |
| View Assigned Shoot | NO | **YES** | **YES** | NO | **YES** | **YES** | NO | NO | NO |
| View Customer Portal | NO | NO | NO | NO | NO | NO | NO | NO | **YES** |
| Access Audit Logs | **YES** | **YES** | NO | NO | NO | NO | NO | NO | NO |

---

## 7. SYSTEM DEPENDENCIES & PACKAGE INVENTORY

### 7.1 Backend Dependencies (`server/`)
```json
{
  "dependencies": {
    "fastify": "^4.26.2",
    "@fastify/cors": "^9.0.1",
    "@fastify/helmet": "^11.1.1",
    "@fastify/cookie": "^9.3.1",
    "@fastify/rate-limit": "^9.1.0",
    "@fastify/jwt": "^8.0.0",
    "argon2": "^0.40.1",
    "zod": "^3.22.4",
    "pg": "^8.11.3",
    "drizzle-orm": "^0.30.4",
    "@aws-sdk/client-s3": "^3.540.0",
    "@aws-sdk/s3-request-presigner": "^3.540.0",
    "razorpay": "^2.9.2",
    "pino": "^8.19.0",
    "pino-pretty": "^10.3.1",
    "bullmq": "^5.4.1",
    "ioredis": "^5.3.2"
  },
  "devDependencies": {
    "typescript": "^5.4.2",
    "@types/node": "^20.11.28",
    "@types/pg": "^8.11.2",
    "drizzle-kit": "^0.20.14",
    "vitest": "^1.4.0",
    "supertest": "^6.3.4",
    "@types/supertest": "^6.0.2",
    "tsx": "^4.7.1"
  }
}
```

### 7.2 Frontend Additions & Upgrades (`root`)
```json
{
  "dependencies": {
    "@tanstack/react-query": "^5.28.4",
    "zod": "^3.22.4",
    "ky": "^1.2.2",
    "lucide-react": "^0.400.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.42.1",
    "vitest": "^1.4.0",
    "@testing-library/react": "^14.2.1"
  }
}
```
*(Firebase SDK, mock client scripts, and local Base64 storage wrappers will be purged during migration).*


---

## 8. STRICT DATA OWNERSHIP & PERSISTENCE TIERS

To permanently eliminate data corruption, data loss, and cache inconsistencies, the application architecture strictly enforces the following data boundary rule:

| Storage Tier | Technology | Authoritative Scope | Permitted Content | Strictly Forbidden Content |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Business Truth** | **PostgreSQL 16 (Relational DB)** | **Authoritative Core Business Data** | Customers, Enquiries, Quotations, Work Orders, Events, Deliverables, Invoices, Payments, Double-entry Ledger, Equipment, Users, Audit Logs | Binary video/photo blobs, transient queue jobs |
| **Tier 2: Asset Storage** | **Cloudflare R2 / AWS S3** | **Authoritative Binary Files** | PDF contracts, high-res deliverables, client proofs, receipts, signature PNGs | Database records, unencrypted passwords |
| **Tier 3: Temporary State** | **Redis 7.2 (Pub/Sub & Queues)** | **Ephemeral Processing State** | Rate limit counters, BullMQ worker queues, session revocation blacklist | Permanent financial records, customer details |
| **Tier 4: UI Runtime State**| **Browser Memory (React State)** | **Volatile Client Presentation** | Active form inputs, modal toggles, in-memory TanStack Query caches | Persistent business records, refresh tokens |
| **Tier 5: Local Preferences**| **Browser LocalStorage** | **Non-Critical Client Preferences** | Collapsed sidebar toggle, UI theme mode (light/dark), table column visibility | **ANY** customer, work order, invoice, payment, ledger, contract, equipment, or booking data |

---

## 9. REALTIME SYNCHRONIZATION ARCHITECTURE

PostgreSQL is the **sole, immutable source of truth**. Realtime events are strictly used as lightweight cache-invalidation signals, never as data transfer pipelines or permanent storage mechanisms.

```mermaid
sequenceDiagram
    autonumber
    actor StaffA as Staff Member A (Desktop)
    actor StaffB as Staff Member B (Laptop)
    participant Fastify as Authoritative Fastify API
    participant PG as PostgreSQL 16 (DB)
    participant Realtime as Realtime Event Broker (Postgres LISTEN/NOTIFY or Supabase Realtime)
    participant TanStack as React Client B (TanStack Query)

    StaffA->>Fastify: POST /api/v1/work-orders/123/status (payload: 'in_progress')
    Fastify->>PG: BEGIN Transaction -> UPDATE work_orders ... -> COMMIT
    PG->>Realtime: Trigger: NOTIFY work_order_updated, { order_id: 123, tenant_id: '...' }
    Realtime-->>TanStack: WebSocket Push: { event: 'work_order_updated', id: 123 }
    Note over TanStack: Client B does NOT use the event payload as authoritative state.<br/>Instead, it invalidates its cache:
    TanStack->>TanStack: queryClient.invalidateQueries(['work-orders', 123])
    TanStack->>Fastify: GET /api/v1/work-orders/123 (Auth Cookie + RLS)
    Fastify->>PG: SELECT * FROM work_orders WHERE id = 123 (RLS Enforced)
    PG-->>Fastify: Fresh, authoritative row
    Fastify-->>TanStack: Authoritative JSON
    TanStack-->>StaffB: UI re-renders with verified state
```

---

## 10. RAZORPAY IDEMPOTENCY & SECURE WEBHOOK PIPELINE

To prevent catastrophic financial errors (duplicate charges, double receipts, corrupted ledger journals, or false order confirmations), all gateway operations execute within an **Idempotent Webhook Processing Engine**.

```mermaid
flowchart TD
    Hook["Inbound Razorpay Webhook Call
(Headers: X-Razorpay-Signature)"] --> Verify["1. Verify HMAC-SHA256 Signature
(Using Server-Side Webhook Secret)"]
    Verify -->|Invalid| Reject["Reject Immediately: HTTP 400 Bad Request
(Log Security Alert)"]
    Verify -->|Valid| Extract["2. Extract Gateway Event ID
(e.g., event_id = 'evt_M123xyz')"]
    Extract --> LockCheck["3. Check payment_webhook_events Table
(BEGIN Transaction)"]
    LockCheck --> AlreadyProcessed{"Already Processed?"}
    AlreadyProcessed -->|YES| ReturnSafe["Return HTTP 200 OK Safely
(No Duplicate Database Mutation)"]
    AlreadyProcessed -->|NO| ProcessMutation["4. Atomic Business Mutation
- Insert payment row with UNIQUE gateway_payment_id
- Update invoice balance_due & status
- Update work_order payment_status
- Append balancing ledger_entries row
- Record event in payment_webhook_events"]
    ProcessMutation --> Commit["5. COMMIT Database Transaction"]
    Commit --> Ack["Return HTTP 200 OK
(Razorpay Acknowledged)"]
```

### Idempotency Safeguards
1. **Database-Level Unique Constraints**:
   - `payments.razorpay_payment_id UNIQUE`: Prevents two payment records from sharing the same gateway transaction ID.
   - `payment_webhook_events.event_id UNIQUE`: Ensures an identical webhook delivery is rejected at the database constraint level.
2. **Atomic Transaction Isolation**:
   - All balance updates, receipts, and ledger debits/credits occur within a single `SERIALIZABLE` or `READ COMMITTED` transaction with row locking (`FOR UPDATE`).

---

## 11. FINANCIAL IMMUTABILITY & AUDIT RULE

1. **Strict Immutability**: Historical financial records in `payments` and `ledger_entries` **CAN NEVER BE UPDATED OR DELETED**.
   - `UPDATE` and `DELETE` queries on `ledger_entries` are blocked by PostgreSQL database triggers.
2. **Correction-Based Accounting**:
   - If an error occurs in an invoice or payment, staff must issue a corresponding **Reversal**, **Adjustment Entry**, **Credit Note**, or **Refund**.
   - Example: A voided Rs. 10,000 cash payment generates an explicit reversing credit/debit entry with reference to the original payment ID.
3. **Auditable Mutations**: Every financial event logs the initiating user ID, client IP, timestamp, and before/after snapshot into `audit_logs`.
