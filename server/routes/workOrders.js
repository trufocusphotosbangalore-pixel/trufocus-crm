/**
 * TRUFOCUS STUDIO ERP — WORK ORDER REST API
 * Module: server/routes/workOrders.js
 * 
 * Provides:
 * - GET    /api/v1/work-orders (Tenant isolated)
 * - GET    /api/v1/work-orders/:id (Tenant isolated)
 * - POST   /api/v1/work-orders (Tenant isolated, transactional)
 * - PATCH  /api/v1/work-orders/:id (Tenant isolated)
 * - DELETE /api/v1/work-orders/:id (Archive / soft-delete, tenant isolated)
 */

import crypto from 'crypto';
import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function workOrderRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/work-orders
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const orders = db.find('work_orders', w => w.status !== 'archived');
        return { data: orders, count: orders.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/work-orders/:id
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const order = db.findOne('work_orders', w => w.id === id || w.legacy_id === id || w.work_order_number === id);
        if (!order) {
          reply.status(404).send({ code: 'WORK_ORDER_NOT_FOUND', message: 'Work order not found' });
          return;
        }

        // Attach related events, deliverables, and payments
        const events = db.find('work_order_events', e => e.work_order_id === order.id);
        const deliverables = db.find('work_order_deliverables', d => d.work_order_id === order.id);
        const payments = db.find('payments', p => p.work_order_id === order.id);

        return {
          data: {
            ...order,
            events,
            deliverables,
            payments
          },
          tenantId
        };
      });
    }
  });

  // 3. POST /api/v1/work-orders
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      const customerId = body.customerId || body.customer_id;
      const projectName = body.projectName || body.project_name;

      if (!customerId || !projectName) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'customerId and projectName are required'
        });
        return;
      }

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const customer = db.findOne('customers', c => c.id === customerId);
        if (!customer) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Referenced customer does not exist' });
          return;
        }

        const id = `wo-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const count = db.find('work_orders').length + 1;
        const workOrderNumber = body.workOrderNumber || body.work_order_number || `TF-2026-${count.toString().padStart(3, '0')}`;

        const pkgAmt = parseFloat(body.packageAmount || body.package_amount || body.totalAmount || body.total_amount || 0);
        const discAmt = parseFloat(body.discountAmount || body.discount_amount || 0);
        const netAmt = pkgAmt - discAmt;
        const advPaid = parseFloat(body.advancePaid || body.advance_paid || 0);
        const balDue = netAmt - advPaid;

        const newOrder = {
          id,
          tenant_id: tenantId,
          customer_id: customerId,
          work_order_number: workOrderNumber,
          project_name: projectName,
          status: body.status || 'draft',
          package_amount: pkgAmt.toFixed(2),
          discount_amount: discAmt.toFixed(2),
          net_amount: netAmt.toFixed(2),
          advance_paid: advPaid.toFixed(2),
          balance_due: balDue.toFixed(2),
          notes: body.notes || null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        db.insert('work_orders', newOrder);
        reply.status(201).send({ data: newOrder, tenantId });
      });
    }
  });

  // 4. PATCH /api/v1/work-orders/:id
  fastify.patch('/:id', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_EDIT),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;
      const updates = req.body || {};

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const existing = db.findOne('work_orders', w => w.id === id);
        if (!existing) {
          reply.status(404).send({ code: 'WORK_ORDER_NOT_FOUND', message: 'Work order not found' });
          return;
        }

        // Recalculate financial balances if amounts are updated
        let net = parseFloat(updates.net_amount || existing.net_amount);
        let adv = parseFloat(updates.advance_paid || existing.advance_paid);
        updates.balance_due = (net - adv).toFixed(2);

        db.update('work_orders', id, updates);
        const updated = db.findOne('work_orders', w => w.id === id);
        return { data: updated, tenantId };
      });
    }
  });

  // 5. DELETE /api/v1/work-orders/:id
  fastify.delete('/:id', {
    preHandler: requirePermission(PERMISSIONS.ORDERS_ARCHIVE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const existing = db.findOne('work_orders', w => w.id === id);
        if (!existing) {
          reply.status(404).send({ code: 'WORK_ORDER_NOT_FOUND', message: 'Work order not found' });
          return;
        }

        // Soft delete / archive
        db.update('work_orders', id, { status: 'archived', archived_at: new Date().toISOString() });
        return { success: true, message: 'Work order archived successfully', id, tenantId };
      });
    }
  });
}

export default workOrderRoutes;
