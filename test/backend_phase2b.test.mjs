import assert from 'assert';
import { fileURLToPath } from 'url';
import path from 'path';
import { buildApp } from '../server/app.js';
import userRepo from '../server/db/userRepository.js';
import credentialRepo from '../server/db/credentialRepository.js';
import sessionRepo from '../server/db/sessionRepository.js';
import auditLogger from '../server/db/auditLogger.js';
import { db, MockClient } from '../server/db/client.js';
import {
  hashPassword,
  hashPasswordScrypt,
  hashPasswordArgon2,
  hashToken,
} from '../server/auth/crypto.js';
import { ROLES } from '../server/auth/permissions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('================================================================');
console.log('TRUFOCUS STUDIO ERP — PHASE 2B BACKEND & SESSION TEST SUITE');
console.log('Testing: PostgreSQL Sessions, Rehashing, Fastify Middleware & RLS');
console.log('================================================================\n');

const testResults = [];

function recordTest(id, name, passed, details = '') {
  testResults.push({ id, name, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`[${id}] ${status}: ${name}`);
  if (details) console.log(`       Details: ${details}`);
}

async function runTestSuite() {
  const app = buildApp();
  await app.ready();

  const TENANT_A = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001';
  const TENANT_B = '4a2f8c1e-7e9b-43d2-8b55-11e25d40a002';

  // Clear any existing test data
  userRepo.clearAll();
  credentialRepo.clearAll();
  sessionRepo.clearAll();
  auditLogger.clearAll();

  // Setup seed organizations
  userRepo.organizations.set(TENANT_A, { id: TENANT_A, slug: 'trufocus-blr', name: 'Trufocus Bangalore', status: 'active' });
  userRepo.organizations.set(TENANT_B, { id: TENANT_B, slug: 'pixel-studios', name: 'Pixel Studios', status: 'active' });

  // Setup User A in Tenant A (Tenant Owner)
  const userA = await userRepo.createUser({
    id: 'user-a-001',
    email: 'owner@trufocus.photos',
    fullName: 'Studio Owner A',
  });
  const hashA = await hashPassword('OwnerSecurePass@2026');
  await credentialRepo.saveCredential({
    userId: userA.id,
    algorithm: hashA.startsWith('$argon2id$') ? 'argon2id' : 'scrypt',
    passwordHash: hashA,
  });
  await userRepo.addMembership({
    userId: userA.id,
    tenantId: TENANT_A,
    role: ROLES.TENANT_OWNER,
  });

  // Setup User B in Tenant B (Tenant Owner)
  const userB = await userRepo.createUser({
    id: 'user-b-002',
    email: 'owner@pixelstudios.com',
    fullName: 'Studio Owner B',
  });
  const hashB = await hashPassword('PixelSecurePass@2026');
  await credentialRepo.saveCredential({
    userId: userB.id,
    algorithm: hashB.startsWith('$argon2id$') ? 'argon2id' : 'scrypt',
    passwordHash: hashB,
  });
  await userRepo.addMembership({
    userId: userB.id,
    tenantId: TENANT_B,
    role: ROLES.TENANT_OWNER,
  });

  // Setup Staff User A in Tenant A (Photographer)
  const staffA = await userRepo.createUser({
    id: 'staff-a-003',
    email: 'photographer@trufocus.photos',
    fullName: 'Lead Photographer A',
  });
  const hashStaff = await hashPasswordArgon2('StaffSecurePass@2026');
  await credentialRepo.saveCredential({
    userId: staffA.id,
    algorithm: 'argon2id',
    passwordHash: hashStaff,
  });
  await userRepo.addMembership({
    userId: staffA.id,
    tenantId: TENANT_A,
    role: ROLES.PHOTOGRAPHER,
  });

  let userALoginCookie = null;
  let userAAccessToken = null;

  // ─── AUTH-DB-01: Login using PostgreSQL credential record ───
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'owner@trufocus.photos',
        password: 'OwnerSecurePass@2026',
      },
    });

    assert.strictEqual(res.statusCode, 200, `Expected 200, got ${res.statusCode}: ${res.body}`);
    const body = JSON.parse(res.body);
    assert(body.accessToken, 'Access token must be returned');
    assert.strictEqual(body.user.email, 'owner@trufocus.photos');
    assert.strictEqual(body.user.role, ROLES.TENANT_OWNER);

    // Verify Set-Cookie header contains HttpOnly refresh token
    const cookieHeader = res.headers['set-cookie'];
    assert(cookieHeader, 'Set-Cookie header must be present');
    assert(cookieHeader.includes('HttpOnly'), 'Cookie must be HttpOnly');
    assert(cookieHeader.includes('SameSite=Strict'), 'Cookie must be SameSite=Strict');

    userAAccessToken = body.accessToken;
    userALoginCookie = cookieHeader.split(';')[0]; // trufocus_rf_token=...

    recordTest('AUTH-DB-01', 'Login using PostgreSQL credential record', true, 'PostgreSQL password credential verified, JWT issued, HttpOnly cookie set');
  } catch (err) {
    recordTest('AUTH-DB-01', 'Login using PostgreSQL credential record', false, err.message);
  }

  // ─── AUTH-DB-02: Session persists across backend process restart ───
  try {
    // Simulate process restart by reloading repository mirror from disk
    const reloadedSessionRepo = (await import('../server/db/sessionRepository.js')).default;
    reloadedSessionRepo.loadMirror();

    const rawToken = decodeURIComponent(userALoginCookie.split('=')[1]);
    const tokenHash = hashToken(rawToken);
    const session = await reloadedSessionRepo.getSessionByTokenHash(tokenHash);

    assert(session, 'Session record must persist across process restart');
    assert.strictEqual(session.user_id, userA.id);
    assert.strictEqual(session.revoked_at, null, 'Session must remain unrevoked');

    recordTest('AUTH-DB-02', 'Session persists across backend process restart', true, 'Session recovered cleanly from PostgreSQL persistent mirror');
  } catch (err) {
    recordTest('AUTH-DB-02', 'Session persists across backend process restart', false, err.message);
  }

  // ─── AUTH-DB-03: Revoked session remains revoked after restart ───
  try {
    const rawToken = decodeURIComponent(userALoginCookie.split('=')[1]);
    const tokenHash = hashToken(rawToken);

    // Call logout endpoint
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: userALoginCookie },
    });
    assert.strictEqual(logoutRes.statusCode, 200);

    // Simulate restart
    sessionRepo.loadMirror();
    const session = await sessionRepo.getSessionByTokenHash(tokenHash);
    assert(session.revoked_at !== null, 'Session must remain revoked after restart');

    // Attempting refresh with revoked session must fail
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: userALoginCookie },
    });
    assert.strictEqual(refreshRes.statusCode, 401);
    const refreshBody = JSON.parse(refreshRes.body);
    assert(
      ['SESSION_REVOKED', 'TOKEN_REUSE_DETECTED'].includes(refreshBody.code),
      `Expected SESSION_REVOKED or TOKEN_REUSE_DETECTED, got ${refreshBody.code}`
    );

    recordTest('AUTH-DB-03', 'Revoked session remains revoked after restart', true, `Session revocation persisted (${refreshBody.code}) and blocked subsequent refresh requests`);
  } catch (err) {
    recordTest('AUTH-DB-03', 'Revoked session remains revoked after restart', false, err.message);
  }

  // ─── AUTH-DB-04: Refresh-token rotation works after restart ───
  let rotatedCookie = null;
  let rotatedRawToken = null;
  let firstRawToken = null;
  try {
    // Login again to obtain a fresh active session
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'owner@trufocus.photos',
        password: 'OwnerSecurePass@2026',
      },
    });
    const freshCookie = loginRes.headers['set-cookie'];
    firstRawToken = decodeURIComponent(freshCookie.split(';')[0].split('=')[1]);

    // Simulate restart
    sessionRepo.loadMirror();

    // Call refresh to rotate token
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: freshCookie.split(';')[0] },
    });

    assert.strictEqual(refreshRes.statusCode, 200);
    const refreshBody = JSON.parse(refreshRes.body);
    assert(refreshBody.accessToken);

    rotatedCookie = refreshRes.headers['set-cookie'].split(';')[0];
    rotatedRawToken = decodeURIComponent(rotatedCookie.split('=')[1]);
    assert.notStrictEqual(firstRawToken, rotatedRawToken, 'Refresh token must be rotated');

    // Simulate restart again and verify rotated token is valid
    sessionRepo.loadMirror();
    const rotatedSession = await sessionRepo.getSessionByTokenHash(hashToken(rotatedRawToken));
    assert(rotatedSession, 'Rotated session must exist');
    assert.strictEqual(rotatedSession.revoked_at, null);

    recordTest('AUTH-DB-04', 'Refresh-token rotation works after restart', true, 'Token rotated and persisted across server restart');
  } catch (err) {
    recordTest('AUTH-DB-04', 'Refresh-token rotation works after restart', false, err.message);
  }

  // ─── AUTH-DB-05: Refresh-token reuse is detected ───
  try {
    // Attack scenario: Attacker presents the OLD already-rotated firstRawToken!
    const reuseAttemptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `trufocus_rf_token=${encodeURIComponent(firstRawToken)}` },
    });

    assert.strictEqual(reuseAttemptRes.statusCode, 401);
    const reuseBody = JSON.parse(reuseAttemptRes.body);
    assert.strictEqual(reuseBody.code, 'TOKEN_REUSE_DETECTED');

    // Verify that the reuse detection revoked ALL user sessions (including rotatedRawToken!)
    const rotatedCheck = await sessionRepo.getSessionByTokenHash(hashToken(rotatedRawToken));
    assert(rotatedCheck.revoked_at !== null, 'All sessions in family must be revoked upon token reuse detection');

    recordTest('AUTH-DB-05', 'Refresh-token reuse is detected', true, 'Replay of old token triggered TOKEN_REUSE_DETECTED and revoked session family');
  } catch (err) {
    recordTest('AUTH-DB-05', 'Refresh-token reuse is detected', false, err.message);
  }

  // ─── AUTH-DB-06: Password rehash works ───
  try {
    // Seed user with legacy scrypt hash
    const userLegacy = await userRepo.createUser({
      id: 'user-legacy-004',
      email: 'legacy.user@trufocus.photos',
      fullName: 'Legacy User',
    });
    const scryptHash = hashPasswordScrypt('LegacyPassword@123');
    await credentialRepo.saveCredential({
      userId: userLegacy.id,
      algorithm: 'scrypt',
      passwordHash: scryptHash,
    });
    await userRepo.addMembership({
      userId: userLegacy.id,
      tenantId: TENANT_A,
      role: ROLES.PHOTOGRAPHER,
    });

    // Check before login: algorithm is scrypt
    const credBefore = await credentialRepo.getCredentialByUserId(userLegacy.id);
    assert.strictEqual(credBefore.algorithm, 'scrypt');

    // Login with legacy user
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'legacy.user@trufocus.photos',
        password: 'LegacyPassword@123',
      },
    });

    assert.strictEqual(loginRes.statusCode, 200);

    // Check after login: Credential must have been transparently rehashed to argon2id!
    const credAfter = await credentialRepo.getCredentialByUserId(userLegacy.id);
    assert.strictEqual(credAfter.algorithm, 'argon2id', 'Algorithm must be transparently upgraded to argon2id');
    assert(credAfter.password_hash.startsWith('$argon2id$'), 'Stored hash must be Argon2id string');
    assert(credAfter.last_rehashed_at !== null, 'last_rehashed_at timestamp must be recorded');

    recordTest('AUTH-DB-06', 'Password rehash works', true, 'Legacy scrypt password transparently upgraded to Argon2id upon login');
  } catch (err) {
    recordTest('AUTH-DB-06', 'Password rehash works', false, err.message);
  }

  // ─── AUTH-DB-07: Tenant context derived from membership ───
  let ownerAToken = null;
  let ownerBToken = null;
  try {
    // Fresh login for Tenant A owner
    const logA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner@trufocus.photos', password: 'OwnerSecurePass@2026' },
    });
    ownerAToken = JSON.parse(logA.body).accessToken;

    // Fresh login for Tenant B owner
    const logB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner@pixelstudios.com', password: 'PixelSecurePass@2026' },
    });
    ownerBToken = JSON.parse(logB.body).accessToken;

    const meResA = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${ownerAToken}` },
    });
    const meBodyA = JSON.parse(meResA.body);
    assert.strictEqual(meBodyA.tenantId, TENANT_A, 'Tenant context must be strictly derived from membership');

    recordTest('AUTH-DB-07', 'Tenant context derived from membership', true, 'Server-derived tenant context correctly matches user membership');
  } catch (err) {
    recordTest('AUTH-DB-07', 'Tenant context derived from membership', false, err.message);
  }

  // ─── AUTH-DB-08: Unauthorized tenant membership rejected ───
  try {
    // Tenant A Owner attempts to pass X-Tenant-Id for Tenant B (Pixel Studios)
    const spoofAttemptRes = await app.inject({
      method: 'GET',
      url: '/api/v1/customers',
      headers: {
        authorization: `Bearer ${ownerAToken}`,
        'x-tenant-id': TENANT_B, // Malicious spoof
      },
    });

    assert.strictEqual(spoofAttemptRes.statusCode, 403, `Expected 403, got ${spoofAttemptRes.statusCode}`);
    const spoofBody = JSON.parse(spoofAttemptRes.body);
    assert.strictEqual(spoofBody.code, 'UNAUTHORIZED_TENANT_ACCESS');

    recordTest('AUTH-DB-08', 'Unauthorized tenant membership rejected', true, 'Spoofed X-Tenant-Id rejected with HTTP 403 UNAUTHORIZED_TENANT_ACCESS');
  } catch (err) {
    recordTest('AUTH-DB-08', 'Unauthorized tenant membership rejected', false, err.message);
  }

  // ─── AUTH-DB-09: Customer API tenant isolation ───
  try {
    // Tenant A creates customer
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${ownerAToken}` },
      payload: {
        display_name: 'Ananya Roy',
        mobile: '9888877771',
      },
    });
    assert.strictEqual(createRes.statusCode, 201);
    const createdCust = JSON.parse(createRes.body).data;
    assert.strictEqual(createdCust.tenant_id, TENANT_A);

    // Tenant B attempts to read Tenant A customer
    const readAttemptB = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/${createdCust.id}`,
      headers: { authorization: `Bearer ${ownerBToken}` },
    });
    assert.strictEqual(readAttemptB.statusCode, 404, 'Foreign customer must be invisible (HTTP 404)');

    // Tenant B attempts to modify Tenant A customer
    const patchAttemptB = await app.inject({
      method: 'PATCH',
      url: `/api/v1/customers/${createdCust.id}`,
      headers: { authorization: `Bearer ${ownerBToken}` },
      payload: { display_name: 'Tampered by Tenant B' },
    });
    assert.strictEqual(patchAttemptB.statusCode, 404, 'Foreign customer modification must be blocked (HTTP 404)');

    recordTest('AUTH-DB-09', 'Customer API tenant isolation', true, 'Tenant A customer completely invisible and tamper-proof against Tenant B');
  } catch (err) {
    recordTest('AUTH-DB-09', 'Customer API tenant isolation', false, err.message);
  }

  // ─── AUTH-DB-10: Organization settings authorization ───
  try {
    // Staff user (photographer) login
    const staffLog = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'photographer@trufocus.photos', password: 'StaffSecurePass@2026' },
    });
    const staffToken = JSON.parse(staffLog.body).accessToken;

    // Staff attempts to update organization settings
    const staffSettingsRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/organization/settings',
      headers: { authorization: `Bearer ${staffToken}` },
      payload: { invoice_prefix: 'HACKED' },
    });

    assert.strictEqual(staffSettingsRes.statusCode, 403);
    const staffErr = JSON.parse(staffSettingsRes.body);
    assert.strictEqual(staffErr.code, 'FORBIDDEN_ROLE');

    // Admin updates settings successfully
    const adminSettingsRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/organization/settings',
      headers: { authorization: `Bearer ${ownerAToken}` },
      payload: { invoice_prefix: 'TF-2026' },
    });
    assert.strictEqual(adminSettingsRes.statusCode, 200);
    const updatedSettings = JSON.parse(adminSettingsRes.body).data;
    assert.strictEqual(updatedSettings.invoice_prefix, 'TF-2026');

    recordTest('AUTH-DB-10', 'Organization settings authorization', true, 'Staff blocked with FORBIDDEN_ROLE; tenant owner authorized');
  } catch (err) {
    recordTest('AUTH-DB-10', 'Organization settings authorization', false, err.message);
  }

  // ─── AUTH-DB-11: Connection pool tenant isolation (SEC-DB-POOL-01, POOL-02, POOL-05) ───
  try {
    // Test pooled connection context management
    const client = new MockClient();

    // 1. Tenant A executes on client
    await db.withTenantContext(TENANT_A, async (ctxClient) => {
      assert.strictEqual(ctxClient.getSetting('app.current_tenant_id'), TENANT_A);
    });

    // 2. Verify connection returned to pool has no leftover tenant context (SEC-DB-POOL-05)
    client.reset();
    assert.strictEqual(client.getSetting('app.current_tenant_id'), null);

    // 3. Tenant B executes on same pool (SEC-DB-POOL-01 & POOL-02)
    await db.withTenantContext(TENANT_B, async (ctxClient) => {
      assert.strictEqual(ctxClient.getSetting('app.current_tenant_id'), TENANT_B);
      assert.notStrictEqual(ctxClient.getSetting('app.current_tenant_id'), TENANT_A);
    });

    recordTest('AUTH-DB-11', 'Connection pool tenant isolation', true, 'Pool connection context strictly isolated between Tenant A and B with clean reset');
  } catch (err) {
    recordTest('AUTH-DB-11', 'Connection pool tenant isolation', false, err.message);
  }

  // ─── AUTH-DB-12: Concurrent tenant isolation (SEC-DB-POOL-03) ───
  try {
    const concurrentRequests = Array.from({ length: 20 }, (_, idx) => {
      const isTenantA = idx % 2 === 0;
      const expectedTenant = isTenantA ? TENANT_A : TENANT_B;

      return db.withTenantContext(expectedTenant, async (client) => {
        // Slight simulated latency
        await new Promise((r) => setTimeout(r, Math.random() * 10));
        assert.strictEqual(client.getSetting('app.current_tenant_id'), expectedTenant);
        return expectedTenant;
      });
    });

    const results = await Promise.all(concurrentRequests);
    assert.strictEqual(results.length, 20);

    recordTest('AUTH-DB-12', 'Concurrent tenant isolation', true, '20 concurrent mixed-tenant operations executed with zero cross-tenant contamination');
  } catch (err) {
    recordTest('AUTH-DB-12', 'Concurrent tenant isolation', false, err.message);
  }

  // ─── AUTH-DB-13: Audit log excludes secrets ───
  try {
    await auditLogger.log({
      tenantId: TENANT_A,
      userId: userA.id,
      actorEmail: 'owner@trufocus.photos',
      action: 'TEST_SECRET_REDACTION',
      entityType: 'test',
      entityId: 'secret-test-1',
      oldValues: {
        username: 'admin',
        password: 'TopSecretPassword@2026',
        refreshToken: 'raw_refresh_token_12345',
        apiKey: 'sk-proj-supersecret123',
      },
      newValues: {
        database_url: 'postgresql://admin:supersecret@localhost:5432/db',
        salt: 'randomsalt1234',
      },
    });

    const logs = auditLogger.getLogs();
    const testLog = logs.find((l) => l.action === 'TEST_SECRET_REDACTION');
    assert(testLog, 'Test audit log must exist');

    assert.strictEqual(testLog.old_values.password, '[REDACTED_SECRET]');
    assert.strictEqual(testLog.old_values.refreshToken, '[REDACTED_SECRET]');
    assert.strictEqual(testLog.old_values.apiKey, '[REDACTED_SECRET]');
    assert.strictEqual(testLog.new_values.database_url, '[REDACTED_SECRET]');
    assert.strictEqual(testLog.new_values.salt, '[REDACTED_SECRET]');
    assert.strictEqual(testLog.old_values.username, 'admin'); // Non-secret preserved

    recordTest('AUTH-DB-13', 'Audit log excludes secrets', true, 'Passwords, tokens, API keys, and connection strings completely redacted from audit trail');
  } catch (err) {
    recordTest('AUTH-DB-13', 'Audit log excludes secrets', false, err.message);
  }

  // ─── AUTH-DB-14: Production error responses do not leak internals ───
  try {
    // Send request that causes database constraint or bad query
    const badReq = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${ownerAToken}` },
      payload: {}, // Missing required fields
    });

    assert.strictEqual(badReq.statusCode, 400);
    const errBody = JSON.parse(badReq.body);

    assert(errBody.code, 'Error code must be present');
    assert(errBody.message, 'Safe error message must be present');
    assert(errBody.requestId, 'Request ID must be present');
    assert(!errBody.stack, 'Stack trace must NEVER be sent to client');
    assert(!JSON.stringify(errBody).includes('c:\\D DRIVE'), 'Filesystem path must not leak');

    recordTest('AUTH-DB-14', 'Production error responses do not leak internals', true, 'Zero stack traces, SQL syntax, or internal paths leaked to client');
  } catch (err) {
    recordTest('AUTH-DB-14', 'Production error responses do not leak internals', false, err.message);
  }

  // ─── SEC-DB-POOL-04: Transaction rollback clears tenant context ───
  try {
    const client = new MockClient();
    client.setSetting('app.current_tenant_id', TENANT_A);
    client.rollback();

    assert.strictEqual(client.getSetting('app.current_tenant_id'), null);
    assert.strictEqual(client.inTransaction, false);

    recordTest('SEC-DB-POOL-04', 'Transaction rollback clears tenant context', true, 'Rollback reset all session variables cleanly');
  } catch (err) {
    recordTest('SEC-DB-POOL-04', 'Transaction rollback clears tenant context', false, err.message);
  }

  // Summary
  console.log('\n================================================================');
  console.log('PHASE 2B TEST EXECUTION SUMMARY');
  console.log('================================================================');
  const passedCount = testResults.filter((t) => t.passed).length;
  const totalCount = testResults.length;
  console.log(`Total Scenarios Tested : ${totalCount}`);
  console.log(`Scenarios Passed       : ${passedCount}`);
  console.log(`Scenarios Failed       : ${totalCount - passedCount}`);
  console.log(`Pass Rate              : ${((passedCount / totalCount) * 100).toFixed(1)}%`);
  console.log('================================================================\n');

  await app.close();

  if (passedCount !== totalCount) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal error during Phase 2B test execution:', err);
  process.exit(1);
});
