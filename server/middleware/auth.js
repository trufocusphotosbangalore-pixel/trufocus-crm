/**
 * TRUFOCUS STUDIO ERP — FASTIFY AUTHENTICATION & TENANT MIDDLEWARE
 * Module: server/middleware/auth.js
 * 
 * Enforces zero-trust server-side authentication and tenant derivation:
 * 1. Reads JWT from Authorization header or secure HttpOnly cookie
 * 2. Validates cryptographic signature and expiration
 * 3. Resolves user and active organization memberships
 * 4. Derives tenant context strictly from verified membership
 * 5. Attaches request.auth context
 */

import { verifyJwt } from '../auth/crypto.js';
import userRepo from '../db/userRepository.js';
import { hasPermission } from '../auth/permissions.js';

/**
 * Extracts raw bearer token from request
 */
function extractToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }

  // Check secure cookie
  if (req.cookies && req.cookies.trufocus_access_token) {
    return req.cookies.trufocus_access_token;
  }

  return null;
}

/**
 * Fastify preHandler: Authenticates request and establishes tenant context
 */
export async function authenticateRequest(req, reply) {
  const token = extractToken(req);

  if (!token) {
    reply.status(401).send({
      code: 'UNAUTHORIZED',
      message: 'Authentication required. No valid access token provided.',
      requestId: req.id,
    });
    return;
  }

  const verification = verifyJwt(token);

  if (!verification.valid) {
    reply.status(401).send({
      code: verification.expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      message: verification.error || 'Authentication token validation failed.',
      requestId: req.id,
    });
    return;
  }

  const payload = verification.payload;
  const user = await userRepo.findById(payload.sub || payload.userId);

  if (!user || user.status !== 'active') {
    reply.status(401).send({
      code: 'USER_DEACTIVATED',
      message: 'User account is inactive or not found.',
      requestId: req.id,
    });
    return;
  }

  // Resolve user's active organization memberships
  const memberships = await userRepo.getMemberships(user.id);

  if (memberships.length === 0 && payload.role !== 'super_admin') {
    reply.status(403).send({
      code: 'NO_ACTIVE_MEMBERSHIP',
      message: 'User does not belong to any active organization.',
      requestId: req.id,
    });
    return;
  }

  // ─── CRITICAL: ZERO-TRUST TENANT CONTEXT DERIVATION ───
  const clientTenantHeader = req.headers['x-tenant-id'] || req.headers['X-Tenant-Id'];
  let activeMembership = null;

  if (clientTenantHeader) {
    // If client requested a specific tenant, explicitly verify that the user has verified membership!
    activeMembership = memberships.find((m) => m.tenant_id === clientTenantHeader && m.status === 'active');
    if (!activeMembership && payload.role !== 'super_admin') {
      reply.status(403).send({
        code: 'UNAUTHORIZED_TENANT_ACCESS',
        message: 'Access Denied: You do not have active membership in the requested organization.',
        requestId: req.id,
      });
      return;
    }
  }

  // Default to membership from token or first active membership
  if (!activeMembership) {
    if (payload.tenantId) {
      activeMembership = memberships.find((m) => m.tenant_id === payload.tenantId) || memberships[0];
    } else {
      activeMembership = memberships[0];
    }
  }

  const tenantId = activeMembership ? activeMembership.tenant_id : payload.tenantId || null;
  const role = activeMembership ? activeMembership.role : payload.role || 'tenant_staff';

  // Attach authoritative context to request
  req.auth = {
    userId: user.id,
    email: user.email,
    fullName: user.full_name,
    organizationId: tenantId,
    tenantId: tenantId,
    membershipId: activeMembership ? activeMembership.id : null,
    role: role,
    sessionId: payload.sessionId || null,
    isSuperAdmin: role === 'super_admin' || payload.role === 'super_admin',
  };
}

/**
 * PreHandler factory: Requires one of the specified roles
 */
export function requireRole(allowedRoles = []) {
  return async function (req, reply) {
    if (!req.auth) {
      reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Authentication required', requestId: req.id });
      return;
    }

    if (req.auth.isSuperAdmin) {
      return; // Super admin bypasses role checks
    }

    if (!allowedRoles.includes(req.auth.role)) {
      reply.status(403).send({
        code: 'FORBIDDEN_ROLE',
        message: `Forbidden: Current role '${req.auth.role}' is not authorized to access this resource.`,
        requestId: req.id,
      });
    }
  };
}

/**
 * PreHandler factory: Requires a specific permission from the permission matrix
 */
export function requirePermission(permission) {
  return async function (req, reply) {
    if (!req.auth) {
      reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Authentication required', requestId: req.id });
      return;
    }

    if (!hasPermission(req.auth.role, permission)) {
      reply.status(403).send({
        code: 'PERMISSION_DENIED',
        message: `Permission Denied: Missing required permission '${permission}'.`,
        requestId: req.id,
      });
    }
  };
}
