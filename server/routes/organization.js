/**
 * TRUFOCUS STUDIO ERP — ORGANIZATION API FOUNDATION
 * Module: server/routes/organization.js
 * 
 * Provides:
 * - GET /api/v1/organization/profile
 * - PATCH /api/v1/organization/profile
 * - GET /api/v1/organization/settings
 * - PATCH /api/v1/organization/settings
 * 
 * Enforces role authorization (Only tenant_owner, tenant_admin).
 * Customer Portal users are strictly forbidden.
 */

import { authenticateRequest, requireRole } from '../middleware/auth.js';
import { ROLES } from '../auth/permissions.js';
import userRepo from '../db/userRepository.js';
import auditLogger from '../db/auditLogger.js';
import db from '../db/client.js';

// In-memory settings store for non-PG fallback
const settingsMemoryStore = new Map();

export async function organizationRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/organization/profile
  fastify.get('/profile', async (req, reply) => {
    // Portal users blocked
    if (req.auth.role === ROLES.PORTAL_USER) {
      reply.status(403).send({ code: 'FORBIDDEN', message: 'Customer portal users cannot access studio profile' });
      return;
    }

    const org = await userRepo.getOrganization(req.auth.tenantId);
    if (!org) {
      reply.status(404).send({ code: 'ORGANIZATION_NOT_FOUND', message: 'Organization profile not found' });
      return;
    }
    return { data: org };
  });

  // 2. PATCH /api/v1/organization/profile (Admin only)
  fastify.patch('/profile', {
    preHandler: requireRole([ROLES.TENANT_OWNER, ROLES.TENANT_ADMIN]),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      // Disallow mutating core system attributes
      delete body.id;
      delete body.created_at;

      const updated = await userRepo.updateOrganization(tenantId, body);

      // Audit Log
      await auditLogger.log({
        tenantId,
        userId: req.auth.userId,
        actorEmail: req.auth.email,
        action: 'ORGANIZATION_PROFILE_UPDATED',
        entityType: 'organizations',
        entityId: tenantId,
        correlationId: req.id,
        newValues: body,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      return { data: updated };
    },
  });

  // 3. GET /api/v1/organization/settings
  fastify.get('/settings', async (req, reply) => {
    if (req.auth.role === ROLES.PORTAL_USER) {
      reply.status(403).send({ code: 'FORBIDDEN', message: 'Customer portal users cannot access studio settings' });
      return;
    }

    const tenantId = req.auth.tenantId;
    let settings = settingsMemoryStore.get(tenantId);

    if (!settings) {
      settings = {
        tenant_id: tenantId,
        invoice_prefix: 'INV',
        quotation_prefix: 'QUO',
        work_order_prefix: 'WO',
        customer_prefix: 'CUST',
        default_tax_rate: 18.0,
        standard_terms: 'Standard Studio Terms apply.',
      };
      settingsMemoryStore.set(tenantId, settings);
    }

    return { data: settings };
  });

  // 4. PATCH /api/v1/organization/settings (Admin only)
  fastify.patch('/settings', {
    preHandler: requireRole([ROLES.TENANT_OWNER, ROLES.TENANT_ADMIN]),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      delete body.id;
      delete body.tenant_id;

      let settings = settingsMemoryStore.get(tenantId) || { tenant_id: tenantId };
      const oldSettings = { ...settings };
      Object.assign(settings, body);
      settingsMemoryStore.set(tenantId, settings);

      // Audit Log
      await auditLogger.log({
        tenantId,
        userId: req.auth.userId,
        actorEmail: req.auth.email,
        action: 'ORGANIZATION_SETTINGS_UPDATED',
        entityType: 'organization_settings',
        entityId: tenantId,
        correlationId: req.id,
        oldValues: oldSettings,
        newValues: settings,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      return { data: settings };
    },
  });
}

export default organizationRoutes;
