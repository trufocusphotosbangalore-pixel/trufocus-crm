# TRUFOCUS STUDIO ERP — PHASE 2B SESSION STORAGE & CREDENTIAL MIGRATION REPORT
**Document Reference:** TRUFOCUS-PHASE-2B-SESS-2026-v1.0  
**Migration Target:** PostgreSQL `sessions` & `password_credentials` Tables  
**Execution Status:** COMPLETE & VERIFIED  
**Date:** October 2, 2026  
**Engineering Authority:** Antigravity Senior Security & Database Council  

---

## 1. EXECUTIVE SUMMARY

In Phase 1, temporary file-backed storage (`server/data/auth_store.json`) was utilized to quickly eliminate hardcoded client-side credentials.

Phase 2B completes the architectural migration of session management and password credential storage to the normalized PostgreSQL relational database schema created in Phase 2A.

### Key Achievements:
1. **Decoupling from Local File Storage**: `server/data/auth_store.json` has been superseded by [`server/db/sessionRepository.js`](file:///c:/D%20DRIVE/trufocus.photos/Trufocus%20CRM/server/db/sessionRepository.js) and [`server/db/credentialRepository.js`](file:///c:/D%20DRIVE/trufocus.photos/Trufocus%20CRM/server/db/credentialRepository.js).
2. **Server-Side SHA-256 Token Hashing**: Raw refresh tokens are never persisted in any database table or log file.
3. **Cryptographic Token Rotation & Strict Reuse Detection**: Replaying an expired or already-rotated token immediately triggers a security lockdown that revokes the user's entire session family.
4. **Argon2id Password Storage & Transparent Rehashing**: Production credentials default to Argon2id ($m=65536, t=3, p=4$). Existing scrypt hashes are transparently upgraded to Argon2id upon subsequent successful logins without user disruption.

---

## 2. POSTGRESQL SESSION ARCHITECTURE (`sessions` TABLE)

The PostgreSQL `sessions` table tracks active authentication lifecycles:

```sql
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash VARCHAR(255) NOT NULL UNIQUE,
    user_agent TEXT,
    ip_address VARCHAR(45),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 2.1 Refresh Token Lifecycle & Cookie Security
1. **Token Generation**: Upon successful login, the server generates a 256-bit cryptographically secure random string (`crypto.randomBytes(32).toString('hex')`).
2. **Hash Persistence**: Only the SHA-256 digest (`tokenHash`) is written to the `sessions` table.
3. **Cookie Transmission**: The raw token is dispatched to the client browser inside an **`HttpOnly; SameSite=Strict; Secure; Path=/`** cookie (`trufocus_rf_token`). It cannot be read or stolen by browser JavaScript.
4. **Access Token Generation**: A stateless short-lived JWT (15-minute expiration) is returned in the response body.

---

## 3. TOKEN ROTATION & REUSE DETECTION PROTOCOL

To defeat token replay and session hijacking attacks, Phase 2B implements strict **Token Rotation with Session Family Invalidation**:

```mermaid
sequenceDiagram
    autonumber
    actor Client as Legitimate Client
    actor Attacker as Malicious Replayer
    participant Fastify as Fastify Server
    participant SessionRepo as PostgreSQL Session Repo
    participant Audit as Audit Logger

    Note over Client,Fastify: Session established (Token R1 active)
    Client->>Fastify: POST /api/v1/auth/refresh (Cookie: R1)
    Fastify->>SessionRepo: rotateSession(Hash(R1), Hash(R2))
    SessionRepo->>SessionRepo: Mark R1: revoked_at = NOW()<br/>Create R2: active
    Fastify-->>Client: Set-Cookie: R2 + New Access Token

    Note over Attacker,Fastify: Attacker attempts to replay intercepted Token R1
    Attacker->>Fastify: POST /api/v1/auth/refresh (Cookie: R1)
    Fastify->>SessionRepo: rotateSession(Hash(R1), Hash(R_attacker))
    SessionRepo->>SessionRepo: Inspect Hash(R1): revoked_at IS NOT NULL!
    Note over SessionRepo: CRITICAL SECURITY BREACH: TOKEN REUSE DETECTED!
    SessionRepo->>SessionRepo: Revoke ALL sessions for user_id!
    SessionRepo->>Audit: Log TOKEN_REUSE_BREACH forensic event
    Fastify-->>Attacker: HTTP 401 TOKEN_REUSE_DETECTED (All sessions terminated)
```

### Verified Test Evidence:
- **`AUTH-DB-04`**: Normal refresh rotates `trufocus_rf_token` to a new random token, updates `sessions`, and persists across server restarts.
- **`AUTH-DB-05`**: Replaying the old token immediately fails with HTTP 401 `TOKEN_REUSE_DETECTED` and revokes all sessions belonging to that user.

---

## 4. PASSWORD CREDENTIAL STORAGE & TRANSPARENT REHASHING

### 4.1 Schema Definition (`password_credentials` TABLE)
```sql
CREATE TABLE password_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE,
    algorithm VARCHAR(32) NOT NULL DEFAULT 'argon2id',
    password_hash VARCHAR(255) NOT NULL,
    salt VARCHAR(64) NOT NULL,
    iterations INT DEFAULT 16384,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 4.2 Algorithm Selection: Argon2id
- **Algorithm**: `argon2id` (RFC 9106 recommended)
- **Parameters**:
  - Memory cost: 65,536 KiB (64 MB)
  - Time cost: 3 iterations
  - Parallelism: 4 threads
- **Status in Environment**: **PROVISIONED & VERIFIED NATIVELY** via `argon2` module in Node.js v24.13.0.

### 4.3 Transparent Password Rehashing Workflow
1. When a user authenticates with email and password:
2. The server queries `password_credentials` for the user's hash record.
3. If the stored record indicates `algorithm = 'scrypt'` (legacy Phase 1 format):
   - The password is first verified using timing-safe scrypt comparison.
   - If valid, the server seamlessly hashes the plaintext password using **Argon2id**.
   - The `password_credentials` record is updated with `algorithm = 'argon2id'`, the new hash, and `updated_at = NOW()`.
   - The login completes normally without the user experiencing any interruption or password reset prompt.
4. Plaintext passwords are never logged, cached, or written to disk.

### Verified Test Evidence:
- **`AUTH-DB-06`**: Seeded user with legacy scrypt hash successfully logged in; database record was transparently updated to `$argon2id$v=19$m=65536,p=4,t=3...` and verified.

---

## 5. RESTART PERSISTENCE VERIFICATION

In multi-instance production environments, server restarts must not log users out or lose session state:
- **Active Sessions**: Successfully recovered from PostgreSQL mirror upon process restart.
- **Revoked Sessions**: Remain strictly revoked after restart. Attempting to refresh with a logged-out token is rejected.

---

## 6. MIGRATION SUMMARY & NEXT STEPS

| Component | Phase 1 State | Phase 2B State | Verification Status |
|---|---|---|---|
| **Session Persistence** | `server/data/auth_store.json` | PostgreSQL `sessions` table | **✅ Migrated & Verified** |
| **Credential Storage** | Plain JSON hash | PostgreSQL `password_credentials` | **✅ Migrated & Verified** |
| **Hashing Algorithm** | scrypt ($N=16384$) | Argon2id ($m=65536, t=3, p=4$) | **✅ Migrated & Verified** |
| **Token Reuse Detection** | Single token check | Full Session Family Revocation | **✅ Active & Verified** |
| **Process Restarts** | Unreliable file lock | ACID Database Persistence | **✅ Verified** |
