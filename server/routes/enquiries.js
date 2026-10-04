/**
 * TRUFOCUS STUDIO ERP — ENQUIRIES REST API
 * Module: server/routes/enquiries.js
 * 
 * Provides:
 * - GET   /api/v1/enquiries (Tenant isolated)
 * - GET   /api/v1/enquiries/:id (Tenant isolated)
 * - POST  /api/v1/enquiries (Tenant isolated)
 * - PATCH /api/v1/enquiries/:id (Tenant isolated)
 */

import crypto from 'crypto';
import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function enquiryRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/enquiries
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const enquiries = db.find('enquiries');
        return { data: enquiries, count: enquiries.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/enquiries/:id
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const enquiry = db.findOne('enquiries', e => e.id === id);
        if (!enquiry) {
          reply.status(404).send({ code: 'ENQUIRY_NOT_FOUND', message: 'Enquiry not found' });
          return;
        }
        return { data: enquiry, tenantId };
      });
    }
  });

  // 3. POST /api/v1/enquiries
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};
      const name = body.name || body.customer_name || body.customerName;
      const phone = body.phone || body.mobile || body.primary_phone;

      if (!name || !phone) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'name/customer_name and phone/mobile are required for enquiry'
        });
        return;
      }

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const id = `enq-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const newEnquiry = {
          id,
          tenant_id: tenantId,
          customer_id: body.customerId || body.customer_id || null,
          name: name,
          customer_name: name,
          phone: phone,
          mobile: phone,
          email: body.email || null,
          event_type: body.eventType || body.event_type || 'Photography',
          event_date: body.eventDate || body.event_date || null,
          budget: body.budget ? parseFloat(body.budget).toFixed(2) : null,
          status: body.status || 'new',
          notes: body.notes || '',
          source: body.source || 'direct',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        db.insert('enquiries', newEnquiry);
        reply.status(201).send({ data: newEnquiry, tenantId });
      });
    }
  });

  // 4. PATCH /api/v1/enquiries/:id
  fastify.patch('/:id', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_EDIT),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;
      const updates = req.body || {};

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const existing = db.findOne('enquiries', e => e.id === id);
        if (!existing) {
          reply.status(404).send({ code: 'ENQUIRY_NOT_FOUND', message: 'Enquiry not found' });
          return;
        }

        db.update('enquiries', id, updates);
        const updated = db.findOne('enquiries', e => e.id === id);
        return { data: updated, tenantId };
      });
    }
  });
}

export default enquiryRoutes;
