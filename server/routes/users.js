/**
 * TRUFOCUS STUDIO ERP — USERS & TEAM MEMBERSHIP REST API
 * Module: server/routes/users.js
 * 
 * Provides:
 * - GET   /api/v1/users (Tenant isolated team directory)
 * - GET   /api/v1/users/:id (User details)
 * - GET   /api/v1/users/memberships (Tenant memberships)
 * - PATCH /api/v1/users/:id/role (Update role via backend authorization)
 */

import { authenticateRequest, requirePermission, requireRole } from '../middleware/auth.js';
import { PERMISSIONS, ROLES } from '../auth/permissions.js';
import userRepo from '../db/userRepository.js';

export async function userRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/users (Team directory for active tenant)
  fastify.get('/', {
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      
      // Get all active users belonging to this tenant
      const tenantUsers = [];
      for (const [userId, memberships] of userRepo.memberships.entries()) {
        const mem = memberships.find(m => m.tenant_id === tenantId && m.status === 'active');
        if (mem) {
          const user = await userRepo.findById(userId);
          if (user) {
            tenantUsers.push({
              id: user.id,
              email: user.email,
              full_name: user.full_name,
              phone: user.phone || null,
              role: mem.role,
              membership_id: mem.id,
              status: user.status,
              created_at: user.created_at
            });
          }
        }
      }

      return { data: tenantUsers, count: tenantUsers.length, tenantId };
    }
  });

  // 2. GET /api/v1/users/:id
  fastify.get('/:id', {
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      const user = await userRepo.findById(id);
      if (!user) {
        reply.status(404).send({ code: 'USER_NOT_FOUND', message: 'User not found' });
        return;
      }

      const memberships = await userRepo.getMemberships(id);
      const tenantMem = memberships.find(m => m.tenant_id === tenantId);
      if (!tenantMem && !req.auth.isSuperAdmin) {
        reply.status(403).send({ code: 'FORBIDDEN', message: 'User does not belong to this tenant' });
        return;
      }

      return {
        data: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          phone: user.phone,
          role: tenantMem ? tenantMem.role : 'none',
          status: user.status
        },
        tenantId
      };
    }
  });

  // 3. GET /api/v1/users/memberships
  fastify.get('/memberships', {
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const mems = [];
      for (const [userId, memberships] of userRepo.memberships.entries()) {
        const mem = memberships.find(m => m.tenant_id === tenantId && m.status === 'active');
        if (mem) mems.push(mem);
      }
      return { data: mems, count: mems.length, tenantId };
    }
  });

  // 4. PATCH /api/v1/users/:id/role
  fastify.patch('/:id/role', {
    preHandler: requirePermission(PERMISSIONS.TENANT_MANAGE_MEMBERS),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;
      const { role } = req.body || {};

      if (!role || !Object.values(ROLES).includes(role)) {
        reply.status(400).send({ code: 'INVALID_ROLE', message: 'Invalid or unknown role specified' });
        return;
      }

      const updated = await userRepo.addMembership({
        userId: id,
        tenantId,
        role
      });

      return {
        success: true,
        message: 'Role updated successfully by backend authorization',
        data: updated,
        tenantId
      };
    }
  });
}

export default userRoutes;
