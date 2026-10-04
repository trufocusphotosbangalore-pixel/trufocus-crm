/**
 * TRUFOCUS STUDIO ERP — QUOTATIONS REST API
 * Module: server/routes/quotations.js
 * 
 * Provides:
 * - GET   /api/v1/quotations (Tenant isolated)
 * - GET   /api/v1/quotations/:id (Tenant isolated, attaches quotation items)
 * - POST  /api/v1/quotations (Tenant isolated, relational quotation items)
 * - PATCH /api/v1/quotations/:id (Tenant isolated)
 */

import crypto from 'crypto';
import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function quotationRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/quotations
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const quotations = db.find('quotations');
        return { data: quotations, count: quotations.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/quotations/:id
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const quotation = db.findOne('quotations', q => q.id === id || q.quotation_number === id);
        if (!quotation) {
          reply.status(404).send({ code: 'QUOTATION_NOT_FOUND', message: 'Quotation not found' });
          return;
        }

        const items = db.find('quotation_items', it => it.quotation_id === quotation.id);
        return { data: { ...quotation, items }, tenantId };
      });
    }
  });

  // 3. POST /api/v1/quotations
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      const clientName = body.clientName || body.client_name || body.customer_name || body.customerName;
      const totalAmount = body.totalAmount || body.total_amount || body.final_amount || body.package_amount;

      if (!clientName || !totalAmount) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'clientName/customer_name and totalAmount/final_amount are required'
        });
        return;
      }

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const id = `qtn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const count = db.find('quotations').length + 1;
        const quotationNumber = body.quotationNumber || body.quotation_number || `QTN-2026-${count.toString().padStart(4, '0')}`;

        const total = parseFloat(totalAmount);
        const newQuotation = {
          id,
          tenant_id: tenantId,
          enquiry_id: body.enquiryId || body.enquiry_id || null,
          customer_id: body.customerId || body.customer_id || null,
          quotation_number: quotationNumber,
          client_name: clientName,
          customer_name: clientName,
          client_phone: body.clientPhone || body.client_phone || body.phone || body.mobile || null,
          client_email: body.clientEmail || body.client_email || body.email || null,
          event_title: body.eventTitle || 'Photography Coverage',
          event_date: body.eventDate || null,
          total_amount: total.toFixed(2),
          status: body.status || 'draft',
          valid_until: body.validUntil || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          notes: body.notes || '',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        db.insert('quotations', newQuotation);

        // Relational insertion of quotation items
        const rawItems = Array.isArray(body.items) ? body.items : [];
        const insertedItems = [];
        for (let i = 0; i < rawItems.length; i++) {
          const it = rawItems[i];
          const itemRecord = {
            id: `qit-${id}-${i + 1}`,
            quotation_id: id,
            description: it.description || `Service Item ${i + 1}`,
            quantity: it.quantity || 1,
            unit_price: parseFloat(it.unitPrice || it.unit_price || 0).toFixed(2),
            total_price: parseFloat(it.totalPrice || it.total_price || 0).toFixed(2)
          };
          db.insert('quotation_items', itemRecord);
          insertedItems.push(itemRecord);
        }

        reply.status(201).send({
          data: { ...newQuotation, items: insertedItems },
          tenantId
        });
      });
    }
  });

  // 4. PATCH /api/v1/quotations/:id
  fastify.patch('/:id', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_EDIT),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;
      const updates = req.body || {};

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const existing = db.findOne('quotations', q => q.id === id);
        if (!existing) {
          reply.status(404).send({ code: 'QUOTATION_NOT_FOUND', message: 'Quotation not found' });
          return;
        }

        db.update('quotations', id, updates);
        const updated = db.findOne('quotations', q => q.id === id);
        return { data: updated, tenantId };
      });
    }
  });
}

export default quotationRoutes;
