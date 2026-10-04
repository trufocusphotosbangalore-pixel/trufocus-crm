import { verifyJwt } from './crypto.js';
import { checkRateLimit, recordRateLimitAttempt, logSecurityEvent, findUserById } from './store.js';

export function parseCookies(req) {
  const list = {};
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return list;

  cookieHeader.split(';').forEach((cookie) => {
    let [name, ...rest] = cookie.split('=');
    name = name?.trim();
    if (!name) return;
    const value = rest.join('=').trim();
    list[name] = decodeURIComponent(value);
  });
  return list;
}

/**
 * Global Security Headers Middleware
 */
export function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self' https: http://localhost:3001; frame-ancestors 'none';"
  );
}

/**
 * Authentication Guard Middleware
 * Extracts and verifies JWT from Authorization: Bearer <token>
 */
export function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Authentication required. Bearer token missing.', code: 'UNAUTHORIZED' }));
    return;
  }

  const { valid, expired, payload, error } = verifyJwt(token);

  if (!valid || !payload) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: expired ? 'Session expired. Please refresh token.' : 'Invalid authentication token.',
        code: expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
      })
    );
    return;
  }

  // Verify user still exists and is active
  const user = findUserById(payload.userId || payload.sub);
  if (!user || user.status !== 'active') {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'User account disabled or not found.', code: 'USER_DISABLED' }));
    return;
  }

  // Populate server-verified user context (Do NOT trust frontend headers or body)
  req.user = {
    userId: user.id,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    fullName: user.fullName,
  };

  if (typeof next === 'function') next();
}

/**
 * Server-Side Role-Based Authorization Guard
 */
export function requireRole(allowedRoles) {
  const rolesArray = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  return function (req, res, next) {
    if (!req.user) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Authentication required.', code: 'UNAUTHORIZED' }));
      return;
    }

    // Platform Super Admin bypasses role check
    if (req.user.role === 'super_admin' || req.user.role === 'tenant_owner') {
      if (typeof next === 'function') return next();
    }

    if (!rolesArray.includes(req.user.role)) {
      logSecurityEvent({
        action: 'ACCESS_DENIED_ROLE',
        userId: req.user.userId,
        email: req.user.email,
        ip: req.socket.remoteAddress,
        status: 'BLOCKED',
        details: { userRole: req.user.role, requiredRoles: rolesArray, path: req.url },
      });

      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'Access Forbidden: Insufficient permissions for this resource.',
          code: 'FORBIDDEN_ROLE',
          requiredRoles: rolesArray,
        })
      );
      return;
    }

    if (typeof next === 'function') next();
  };
}

/**
 * Server-Side Tenant Isolation Guard
 */
export function requireTenant(req, res, next) {
  if (!req.user || !req.user.tenantId) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Tenant context missing from verified session.', code: 'TENANT_REQUIRED' }));
    return;
  }

  // Inject verified tenant ID into request context
  req.tenantId = req.user.tenantId;
  if (typeof next === 'function') next();
}
