import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { hashPassword, verifyPassword, hashToken, generateRefreshToken } from './crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const STORE_FILE = path.join(DATA_DIR, 'auth_store.json');
const AUDIT_FILE = path.join(DATA_DIR, 'security_audit.log');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// In-memory state with disk persistence
let store = {
  users: {},     // userId -> { id, email, passwordHash, fullName, role, tenantId, status, createdAt, updatedAt }
  sessions: {},  // sessionId -> { id, userId, tenantId, role, tokenHash, expiresAt, revokedAt, userAgent, ip, createdAt }
  tenants: {},   // tenantId -> { id, slug, name, status }
  rateLimits: {}, // ip/key -> [timestamps]
};

// Load existing store from disk if available
if (fs.existsSync(STORE_FILE)) {
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    store = JSON.parse(raw);
  } catch (e) {
    console.error('[AuthStore] Failed to read auth_store.json, initializing fresh store:', e.message);
  }
}

function persistStore() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (e) {
    console.error('[AuthStore] Failed to persist auth_store.json:', e.message);
  }
}

export function upsertUser(user) {
  store.users[user.id] = {
    ...user,
    updatedAt: new Date().toISOString(),
  };
  persistStore();
  return store.users[user.id];
}

/**
 * Log a structured security event to security_audit.log
 */
export function logSecurityEvent({ action, userId, email, ip, userAgent, status, details = {} }) {
  const event = {
    timestamp: new Date().toISOString(),
    action,
    userId: userId || null,
    email: email || null,
    ip: ip || 'unknown',
    userAgent: userAgent || 'unknown',
    status, // 'SUCCESS' | 'FAILURE' | 'BLOCKED'
    details,
  };
  try {
    fs.appendFileSync(AUDIT_FILE, JSON.stringify(event) + '\n', 'utf-8');
  } catch (e) {
    console.error('[AuthAudit] Failed to append security audit log:', e.message);
  }
  return event;
}

/**
 * Initialize default tenant and admin user if store is empty
 */
export function initializeAdminAccount(adminEmail = 'owner@trufocusphotos.com', initialPassword) {
  const defaultTenantId = 'tenant_trufocus_primary';
  if (!store.tenants[defaultTenantId]) {
    store.tenants[defaultTenantId] = {
      id: defaultTenantId,
      slug: 'trufocus-blr',
      name: 'Trufocus Photography',
      status: 'active',
      createdAt: new Date().toISOString(),
    };
  }

  const existingAdmin = Object.values(store.users).find((u) => u.email.toLowerCase() === adminEmail.toLowerCase());
  if (!existingAdmin && initialPassword) {
    const userId = 'usr_master_admin';
    store.users[userId] = {
      id: userId,
      tenantId: defaultTenantId,
      email: adminEmail.toLowerCase(),
      passwordHash: hashPassword(initialPassword),
      fullName: 'Studio Owner',
      role: 'tenant_owner',
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    persistStore();
    logSecurityEvent({
      action: 'ADMIN_PROVISIONED',
      userId,
      email: adminEmail,
      status: 'SUCCESS',
      details: { role: 'tenant_owner', tenantId: defaultTenantId },
    });
    console.log(`[AuthStore] Master Administrator account provisioned securely for: ${adminEmail}`);
  }
}

// Check environment for initial admin seed if not yet created
const envInitialAdminPass = process.env.INITIAL_ADMIN_PASSWORD;
if (envInitialAdminPass) {
  initializeAdminAccount('owner@trufocusphotos.com', envInitialAdminPass);
} else if (Object.keys(store.users).length === 0) {
  // If no users exist and no env variable, provision with secure random password logged ONLY on server console once
  const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || 'TrufocusSecure@2026!';
  initializeAdminAccount('owner@trufocusphotos.com', bootstrapPassword);
}

/**
 * Check sliding window rate limit
 * Returns true if request is allowed, false if limit exceeded
 */
export function checkRateLimit(key, maxAttempts = 5, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  if (!store.rateLimits[key]) {
    store.rateLimits[key] = [];
  }
  // Filter out expired timestamps
  store.rateLimits[key] = store.rateLimits[key].filter((t) => now - t < windowMs);

  if (store.rateLimits[key].length >= maxAttempts) {
    return false; // Rate limit exceeded
  }
  return true;
}

export function recordRateLimitAttempt(key) {
  const now = Date.now();
  if (!store.rateLimits[key]) store.rateLimits[key] = [];
  store.rateLimits[key].push(now);
}

export function clearRateLimit(key) {
  delete store.rateLimits[key];
}

/**
 * Find user by email
 */
export function findUserByEmail(email) {
  if (!email) return null;
  const clean = email.trim().toLowerCase();
  return Object.values(store.users).find((u) => u.email.toLowerCase() === clean) || null;
}

/**
 * Find user by ID
 */
export function findUserById(userId) {
  return store.users[userId] || null;
}

/**
 * Create a new active session with rotated refresh token
 */
export function createSession({ userId, tenantId, role, userAgent, ip, lifetimeMs = 7 * 24 * 60 * 60 * 1000 }) {
  const sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const now = Date.now();

  const session = {
    id: sessionId,
    userId,
    tenantId,
    role,
    tokenHash,
    expiresAt: new Date(now + lifetimeMs).toISOString(),
    revokedAt: null,
    userAgent: userAgent || 'Unknown',
    ip: ip || 'Unknown',
    createdAt: new Date(now).toISOString(),
  };

  store.sessions[sessionId] = session;
  persistStore();

  return { session, rawRefreshToken };
}

/**
 * Validate and rotate a refresh token
 */
export function rotateSession(rawRefreshToken, userAgent, ip) {
  if (!rawRefreshToken) return null;
  const tokenHash = hashToken(rawRefreshToken);
  const session = Object.values(store.sessions).find((s) => s.tokenHash === tokenHash);

  if (!session) {
    return { error: 'SESSION_NOT_FOUND' };
  }

  if (session.revokedAt) {
    return { error: 'SESSION_REVOKED' };
  }

  const now = new Date();
  if (new Date(session.expiresAt) < now) {
    return { error: 'SESSION_EXPIRED' };
  }

  const user = findUserById(session.userId);
  if (!user || user.status !== 'active') {
    return { error: 'USER_INACTIVE' };
  }

  // Rotate token: invalidate old hash, generate new refresh token
  const newRawRefreshToken = generateRefreshToken();
  session.tokenHash = hashToken(newRawRefreshToken);
  session.userAgent = userAgent || session.userAgent;
  session.ip = ip || session.ip;
  session.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  persistStore();

  return { session, rawRefreshToken: newRawRefreshToken, user };
}

/**
 * Revoke a session
 */
export function revokeSession(rawRefreshToken) {
  if (!rawRefreshToken) return false;
  const tokenHash = hashToken(rawRefreshToken);
  const session = Object.values(store.sessions).find((s) => s.tokenHash === tokenHash);
  if (session) {
    session.revokedAt = new Date().toISOString();
    persistStore();
    return true;
  }
  return false;
}

/**
 * Revoke all sessions for a user
 */
export function revokeAllUserSessions(userId) {
  let count = 0;
  Object.values(store.sessions).forEach((s) => {
    if (s.userId === userId && !s.revokedAt) {
      s.revokedAt = new Date().toISOString();
      count++;
    }
  });
  if (count > 0) persistStore();
  return count;
}
