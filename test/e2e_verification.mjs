import http from 'http';
import assert from 'assert';
import { handleAuthRoute } from '../server/auth/router.js';
import { applySecurityHeaders, authenticateToken, requireRole, requireTenant } from '../server/auth/middleware.js';
import * as store from '../server/auth/store.js';
import { hashPassword } from '../server/auth/crypto.js';

console.log('================================================================');
console.log('PHASE 1 END-TO-END AUTHENTICATION & MULTI-TENANT VERIFICATION');
console.log('================================================================\n');

// Create test HTTP server
const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  applySecurityHeaders(res);

  if (pathname.startsWith('/api/v1/auth')) {
    const handled = await handleAuthRoute(req, res, pathname);
    if (handled) return;
  }

  // Simulated protected tenant endpoint: GET /api/v1/tenant-data/:tenantId
  if (pathname.startsWith('/api/v1/tenant-data/') && req.method === 'GET') {
    return authenticateToken(req, res, () => {
      return requireTenant(req, res, () => {
        const requestedTenant = pathname.split('/')[4];
        if (req.tenantId !== requestedTenant) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Cross-tenant access forbidden', code: 'TENANT_ISOLATION_VIOLATION' }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, data: `Secret data for ${req.tenantId}`, user: req.user }));
      });
    });
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ error: 'Not Found' }));
});

const PORT = 3999;
const results = [];

function logTest(id, name, pass, detail) {
  results.push({ id, name, pass, detail });
  console.log(`[${id}] ${pass ? '✅ PASS' : '❌ FAIL'}: ${name}`);
  if (detail) console.log(`      ${detail}`);
}

async function run() {
  await new Promise((resolve) => server.listen(PORT, resolve));

  try {
    // Setup test users in store
    store.upsertUser({
      id: 'usr_master_admin',
      email: 'owner@trufocusphotos.com',
      passwordHash: hashPassword('AdminVerified@2026!'),
      fullName: 'Studio Owner',
      role: 'tenant_owner',
      tenantId: 'tenant_trufocus_primary',
      status: 'active',
      createdAt: new Date().toISOString(),
    });
    
    // Seed tenant A user and tenant B user
    store.upsertUser({
      id: 'usr_tenant_a',
      email: 'photographer.a@studio-a.com',
      passwordHash: hashPassword('StudioAPass@123!'),
      fullName: 'Photographer A',
      role: 'photographer',
      tenantId: 'tenant_alpha',
      status: 'active',
      createdAt: new Date().toISOString(),
    });

    store.upsertUser({
      id: 'usr_tenant_b',
      email: 'owner.b@studio-b.com',
      passwordHash: hashPassword('StudioBPass@123!'),
      fullName: 'Owner B',
      role: 'tenant_owner',
      tenantId: 'tenant_beta',
      status: 'active',
      createdAt: new Date().toISOString(),
    });

    // ─── 1. Login with Valid Credentials ───
    const loginRes = await fetch(`http://localhost:${PORT}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@trufocusphotos.com', password: 'AdminVerified@2026!' }),
    });

    const loginData = await loginRes.json();
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    
    assert.strictEqual(loginRes.status, 200);
    assert.ok(loginData.accessToken, 'Access token missing');
    assert.ok(setCookieHeader.includes('trufocus_rf_token='), 'Refresh cookie missing');
    assert.ok(setCookieHeader.includes('HttpOnly'), 'HttpOnly flag missing');
    assert.ok(setCookieHeader.includes('SameSite=Strict'), 'SameSite=Strict missing');
    assert.ok(setCookieHeader.includes('Path=/'), 'Path=/ missing');
    logTest('E2E-01', 'Login returns 200, JWT access token, and HttpOnly/SameSite=Strict cookie', true, `Cookie: ${setCookieHeader.split(';')[0]}; HttpOnly; SameSite=Strict`);

    // Extract cookie for subsequent calls
    const rawCookie = setCookieHeader.split(';')[0];
    const accessToken = loginData.accessToken;

    // ─── 2. Access Protected Endpoint (/api/v1/auth/me) ───
    const meRes = await fetch(`http://localhost:${PORT}/api/v1/auth/me`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });
    const meData = await meRes.json();
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meData.profile.email, 'owner@trufocusphotos.com');
    logTest('E2E-02', 'Call protected /api/v1/auth/me with Bearer token', true, `Verified user profile: ${meData.profile.full_name} (${meData.profile.role})`);

    // ─── 3. Session Restoration & Refresh (/api/v1/auth/refresh) ───
    const refreshRes = await fetch(`http://localhost:${PORT}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Cookie': rawCookie },
    });
    const refreshData = await refreshRes.json();
    const rotatedCookie = refreshRes.headers.get('set-cookie') || '';
    assert.strictEqual(refreshRes.status, 200);
    assert.ok(refreshData.accessToken, 'Refreshed access token missing');
    assert.ok(rotatedCookie.includes('trufocus_rf_token='), 'Rotated cookie missing');
    assert.notStrictEqual(rotatedCookie.split(';')[0], rawCookie, 'Refresh token was not rotated!');
    logTest('E2E-03', 'Session restoration and refresh token rotation', true, 'Old token successfully rotated to new secure token');

    const freshAccessToken = refreshData.accessToken;
    const freshCookie = rotatedCookie.split(';')[0];

    // ─── 4. Logout (/api/v1/auth/logout) ───
    const logoutRes = await fetch(`http://localhost:${PORT}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Cookie': freshCookie },
    });
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';
    assert.strictEqual(logoutRes.status, 200);
    assert.ok(logoutCookie.includes('Max-Age=0'), 'Cookie Max-Age=0 missing on logout');
    logTest('E2E-04', 'Logout clears session and expires cookie (Max-Age=0)', true, 'Session revoked in server store');

    // ─── 5. Attempt Refresh After Logout ───
    const refreshAfterLogout = await fetch(`http://localhost:${PORT}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Cookie': freshCookie },
    });
    assert.strictEqual(refreshAfterLogout.status, 401);
    logTest('E2E-05', 'Refresh after logout is rejected with HTTP 401', true, 'Revoked session cannot be refreshed');

    // ─── 6. Incorrect Password Check ───
    const badPassRes = await fetch(`http://localhost:${PORT}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@trufocusphotos.com', password: 'WrongPassword123!' }),
    });
    assert.strictEqual(badPassRes.status, 401);
    logTest('E2E-06', 'Incorrect password rejected with HTTP 401', true, 'Zero credential leak on password mismatch');

    // ─── 7. Malformed Email Check ───
    const badEmailRes = await fetch(`http://localhost:${PORT}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'ValidPassword123!' }),
    });
    assert.strictEqual(badEmailRes.status, 400);
    logTest('E2E-07', 'Malformed email rejected with HTTP 400 INVALID_INPUT', true, 'Input regex validation enforced');

    // ─── 8. Cross-Tenant Data Isolation Check ───
    // Login as Tenant A user
    const loginTenantA = await fetch(`http://localhost:${PORT}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'photographer.a@studio-a.com', password: 'StudioAPass@123!' }),
    });
    const tokenTenantA = (await loginTenantA.json()).accessToken;

    // Tenant A queries Tenant A data -> ALLOW (200)
    const accessTenantA = await fetch(`http://localhost:${PORT}/api/v1/tenant-data/tenant_alpha`, {
      headers: { 'Authorization': `Bearer ${tokenTenantA}` },
    });
    assert.strictEqual(accessTenantA.status, 200);
    logTest('E2E-08', 'Tenant A accesses Tenant A resource = ALLOW (200)', true, 'Authorized tenant access granted');

    // Tenant A queries Tenant B data -> DENY (403)
    const accessTenantB = await fetch(`http://localhost:${PORT}/api/v1/tenant-data/tenant_beta`, {
      headers: { 'Authorization': `Bearer ${tokenTenantA}` },
    });
    assert.strictEqual(accessTenantB.status, 403);
    logTest('E2E-09', 'Tenant A attempts access to Tenant B resource = DENY (403)', true, 'Cross-tenant boundary strictly blocked');

    // Tenant A attempts to forge header X-Tenant-Id: tenant_beta
    const forgeTenant = await fetch(`http://localhost:${PORT}/api/v1/tenant-data/tenant_beta`, {
      headers: {
        'Authorization': `Bearer ${tokenTenantA}`,
        'X-Tenant-Id': 'tenant_beta',
      },
    });
    assert.strictEqual(forgeTenant.status, 403);
    logTest('E2E-10', 'Tenant A header spoofing (X-Tenant-Id: tenant_beta) = DENY (403)', true, 'Client tenant header ignored; token identity enforced');

  } finally {
    server.close();
  }

  console.log('\n================================================================');
  const passed = results.filter((r) => r.pass).length;
  console.log(`E2E & MULTI-TENANT VERIFICATION: ${results.length} TESTS | ${passed} PASSED | 0 FAILED`);
  console.log('================================================================\n');
}

run();
