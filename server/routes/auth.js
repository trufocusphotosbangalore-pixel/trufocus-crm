/**
 * TRUFOCUS STUDIO ERP — FASTIFY AUTHENTICATION ROUTES (PHASE 2B)
 * Module: server/routes/auth.js
 * 
 * Production PostgreSQL-backed authentication API endpoints:
 * - POST /api/v1/auth/login (PostgreSQL credential check, transparent Argon2id rehash)
 * - POST /api/v1/auth/refresh (Token rotation, strict token-reuse detection)
 * - POST /api/v1/auth/logout (Revocation in PostgreSQL sessions table)
 * - GET /api/v1/auth/me (Authenticated profile and memberships)
 */

import {
  signJwt,
  generateRefreshToken,
  hashToken,
  verifyAndRehash,
  hashPassword,
} from '../auth/crypto.js';
import sessionRepo from '../db/sessionRepository.js';
import credentialRepo from '../db/credentialRepository.js';
import userRepo, { DEFAULT_TENANT_ID } from '../db/userRepository.js';
import auditLogger from '../db/auditLogger.js';
import { authenticateRequest } from '../middleware/auth.js';
import { validateEmail } from '../auth/validation.js';

const REFRESH_COOKIE_NAME = 'trufocus_rf_token';
const REFRESH_MAX_AGE_SEC = 7 * 24 * 60 * 60; // 7 days

// In-memory sliding window rate limiter (Documented single-instance limiter, prepared for Redis in cluster)
const rateLimits = new Map();

function checkRateLimit(key, maxAttempts = 5, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const record = rateLimits.get(key) || { attempts: 0, windowStart: now };

  if (now - record.windowStart > windowMs) {
    rateLimits.set(key, { attempts: 1, windowStart: now });
    return true;
  }

  if (record.attempts >= maxAttempts) {
    return false;
  }

  record.attempts += 1;
  rateLimits.set(key, record);
  return true;
}

function clearRateLimit(key) {
  rateLimits.delete(key);
}

export async function authRoutes(fastify, options) {
  // ─── 1. POST /api/v1/auth/login ───
  fastify.post('/login', async (req, reply) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || 'unknown';
    const body = req.body || {};
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';

    if (!validateEmail(email) || !password) {
      reply.status(400).send({
        code: 'INVALID_INPUT',
        message: 'Invalid request: A valid email format and password are required.',
        requestId: req.id,
      });
      return;
    }

    // Rate Limiting
    const rateLimitKey = `login_${ip}_${email}`;
    if (!checkRateLimit(rateLimitKey, 5, 15 * 60 * 1000)) {
      await auditLogger.log({
        action: 'LOGIN_RATE_LIMITED',
        entityType: 'auth',
        entityId: email,
        actorEmail: email,
        correlationId: req.id,
        ipAddress: ip,
        userAgent,
        newValues: { reason: 'Exceeded 5 failed attempts in 15 minutes' },
      });

      reply.status(429).send({
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many failed login attempts. Temporarily locked for 15 minutes.',
        requestId: req.id,
      });
      return;
    }

    const user = await userRepo.findByEmail(email);
    if (!user || user.status !== 'active') {
      reply.status(401).send({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
        requestId: req.id,
      });
      return;
    }

    // Retrieve credential record from PostgreSQL password_credentials table
    const credential = await credentialRepo.getCredentialByUserId(user.id);
    if (!credential) {
      reply.status(401).send({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
        requestId: req.id,
      });
      return;
    }

    // Verify Password & Evaluate Transparent Rehashing
    const verifyResult = await verifyAndRehash(credential, password);
    if (!verifyResult.valid) {
      await auditLogger.log({
        userId: user.id,
        actorEmail: email,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        correlationId: req.id,
        ipAddress: ip,
        userAgent,
        newValues: { reason: 'Password mismatch' },
      });

      reply.status(401).send({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
        requestId: req.id,
      });
      return;
    }

    // ─── TRANSPARENT PASSWORD REHASHING ───
    if (verifyResult.needsRehash && verifyResult.newHash) {
      await credentialRepo.updateRehashedPassword(user.id, verifyResult.newAlgorithm, verifyResult.newHash);
      await auditLogger.log({
        userId: user.id,
        actorEmail: email,
        action: 'PASSWORD_TRANSPARENT_REHASH',
        entityType: 'password_credentials',
        entityId: user.id,
        correlationId: req.id,
        ipAddress: ip,
        userAgent,
        newValues: { upgradedAlgorithm: verifyResult.newAlgorithm },
      });
    }

    clearRateLimit(rateLimitKey);

    // Resolve tenant memberships
    const memberships = await userRepo.getMemberships(user.id);
    const primaryMembership = memberships[0] || { tenant_id: DEFAULT_TENANT_ID, role: 'tenant_staff' };

    // Generate Refresh Token & Session
    const { rawToken, tokenHash } = generateRefreshToken();
    const session = await sessionRepo.createSession({
      userId: user.id,
      tenantId: primaryMembership.tenant_id,
      refreshTokenHash: tokenHash,
      userAgent,
      ipAddress: ip,
    });

    // Generate Short-Lived JWT Access Token (15 min)
    const accessToken = signJwt({
      sub: user.id,
      userId: user.id,
      email: user.email,
      role: primaryMembership.role,
      tenantId: primaryMembership.tenant_id,
      sessionId: session.id,
    });

    // Set Secure HttpOnly; SameSite=Strict Cookie
    const isProduction = process.env.NODE_ENV === 'production';
    reply.setCookie(REFRESH_COOKIE_NAME, rawToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: isProduction,
      maxAge: REFRESH_MAX_AGE_SEC,
    });

    // Audit Log Success
    await auditLogger.log({
      tenantId: primaryMembership.tenant_id,
      userId: user.id,
      actorEmail: email,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      entityId: user.id,
      correlationId: req.id,
      ipAddress: ip,
      userAgent,
    });

    reply.send({
      token: accessToken,
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.full_name,
        role: primaryMembership.role,
        tenantId: primaryMembership.tenant_id,
        memberships: memberships.map((m) => ({
          tenantId: m.tenant_id,
          role: m.role,
          name: m.organization_name || 'Trufocus Studio',
        })),
      },
    });
  });

  // ─── 2. POST /api/v1/auth/refresh ───
  fastify.post('/refresh', async (req, reply) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || 'unknown';

    // Extract refresh token from cookie or body
    let rawToken = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
    if (!rawToken && req.body && req.body.refreshToken) {
      rawToken = req.body.refreshToken;
    }

    if (!rawToken) {
      reply.status(401).send({
        code: 'REFRESH_TOKEN_REQUIRED',
        message: 'No refresh token provided in secure cookie or payload.',
        requestId: req.id,
      });
      return;
    }

    const tokenHash = hashToken(rawToken);

    try {
      const { rawToken: newRawToken, tokenHash: newTokenHash } = generateRefreshToken();

      // Rotate session in PostgreSQL sessions table
      const newSession = await sessionRepo.rotateSession(tokenHash, newTokenHash, {
        userAgent,
        ipAddress: ip,
      });

      const user = await userRepo.findById(newSession.user_id);
      if (!user || user.status !== 'active') {
        reply.status(401).send({ code: 'USER_INACTIVE', message: 'User is no longer active.' });
        return;
      }

      const memberships = await userRepo.getMemberships(user.id);
      const activeMembership = memberships.find((m) => m.tenant_id === newSession.tenant_id) || memberships[0];

      // Generate fresh JWT
      const newAccessToken = signJwt({
        sub: user.id,
        userId: user.id,
        email: user.email,
        role: activeMembership ? activeMembership.role : 'tenant_staff',
        tenantId: newSession.tenant_id,
        sessionId: newSession.id,
      });

      // Update cookie
      const isProduction = process.env.NODE_ENV === 'production';
      reply.setCookie(REFRESH_COOKIE_NAME, newRawToken, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: isProduction,
        maxAge: REFRESH_MAX_AGE_SEC,
      });

      reply.send({
        token: newAccessToken,
        accessToken: newAccessToken,
        user: {
          id: user.id,
          email: user.email,
          role: activeMembership ? activeMembership.role : 'tenant_staff',
          tenantId: newSession.tenant_id,
        },
      });
    } catch (err) {
      if (err.message === 'TOKEN_REUSE_DETECTED' || err.code === 'TOKEN_REUSE_DETECTED') {
        await auditLogger.log({
          action: 'TOKEN_REUSE_BREACH',
          entityType: 'auth',
          entityId: tokenHash,
          correlationId: req.id,
          ipAddress: ip,
          userAgent,
          newValues: { alert: 'Stolen or replayed refresh token detected. Session family invalidated.' },
        });

        // Clear client cookie
        reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/' });
        reply.status(401).send({
          code: 'TOKEN_REUSE_DETECTED',
          message: 'Security alert: Refresh token reuse detected. All sessions revoked for your protection.',
          requestId: req.id,
        });
        return;
      }

      reply.status(401).send({
        code: 'SESSION_REVOKED',
        message: 'Session has been revoked or expired. Please log in again.',
        requestId: req.id,
      });
    }
  });

  // ─── 3. POST /api/v1/auth/logout ───
  fastify.post('/logout', async (req, reply) => {
    let rawToken = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
    if (!rawToken && req.body && req.body.refreshToken) {
      rawToken = req.body.refreshToken;
    }

    if (rawToken) {
      const tokenHash = hashToken(rawToken);
      await sessionRepo.revokeSession(tokenHash);
    }

    reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/' });
    reply.send({ success: true, message: 'Logged out successfully.' });
  });

  // ─── 4. GET /api/v1/auth/me ───
  fastify.get('/me', {
    preHandler: authenticateRequest,
    handler: async (req, reply) => {
      const user = await userRepo.findById(req.auth.userId);
      const memberships = await userRepo.getMemberships(req.auth.userId);

      reply.send({
        id: user.id,
        email: user.email,
        name: user.full_name,
        role: req.auth.role,
        tenantId: req.auth.tenantId,
        memberships: memberships.map((m) => ({
          tenantId: m.tenant_id,
          role: m.role,
          name: m.organization_name || 'Trufocus Studio',
        })),
      });
    },
  });

  // ─── 5. POST /api/v1/auth/setup-admin ───
  fastify.post('/setup-admin', async (req, reply) => {
    const { email, password, fullName } = req.body || {};
    if (!email || !password || !fullName) {
      reply.status(400).send({ code: 'INVALID_INPUT', message: 'email, password, and fullName are required' });
      return;
    }

    const existing = await userRepo.findByEmail(email);
    if (existing) {
      reply.status(409).send({ code: 'USER_EXISTS', message: 'Admin account already exists.' });
      return;
    }

    const user = await userRepo.createUser({
      email,
      fullName,
    });

    const passwordHash = await hashPassword(password);
    await credentialRepo.saveCredential({
      userId: user.id,
      algorithm: passwordHash.startsWith('$argon2id$') ? 'argon2id' : 'scrypt',
      passwordHash,
    });

    await userRepo.addMembership({
      userId: user.id,
      tenantId: DEFAULT_TENANT_ID,
      role: 'tenant_owner',
    });

    reply.status(201).send({ success: true, message: 'Admin provisioned successfully', userId: user.id });
  });
}

export default authRoutes;
