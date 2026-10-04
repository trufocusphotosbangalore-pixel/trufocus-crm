/**
 * TRUFOCUS STUDIO ERP — INVOICES REST API
 * Module: server/routes/invoices.js
 * 
 * Provides:
 * - GET    /api/v1/invoices (Tenant isolated)
 * - GET    /api/v1/invoices/:id (Tenant isolated)
 * - POST   /api/v1/invoices (Tenant isolated, transactional)
 */

import crypto from 'crypto';
import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function invoiceRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/invoices
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.INVOICES_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const invoices = db.find('invoices');
        return { data: invoices, count: invoices.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/invoices/:id
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.INVOICES_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const invoice = db.findOne('invoices', inv => inv.id === id || inv.invoice_number === id);
        if (!invoice) {
          reply.status(404).send({ code: 'INVOICE_NOT_FOUND', message: 'Invoice not found' });
          return;
        }

        const items = db.find('invoice_items', item => item.invoice_id === invoice.id);
        return { data: { ...invoice, items }, tenantId };
      });
    }
  });

  // 3. POST /api/v1/invoices
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.INVOICES_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      if (!body.customerId || !body.totalAmount) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'customerId and totalAmount are required'
        });
        return;
      }

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const customer = db.findOne('customers', c => c.id === body.customerId);
        if (!customer) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Referenced customer does not exist' });
          return;
        }

        const id = `inv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const count = db.find('invoices').length + 1;
        const invoiceNumber = body.invoiceNumber || `INV-2026-${count.toString().padStart(4, '0')}`;
        const total = parseFloat(body.totalAmount);
        const paid = parseFloat(body.paidAmount || 0);

        const newInvoice = {
          id,
          tenant_id: tenantId,
          customer_id: body.customerId,
          work_order_id: body.workOrderId || null,
          invoice_number: invoiceNumber,
          issue_date: body.issueDate || new Date().toISOString().slice(0, 10),
          due_date: body.dueDate || new Date().toISOString().slice(0, 10),
          subtotal: parseFloat(body.subtotal || total).toFixed(2),
          tax_amount: parseFloat(body.taxAmount || 0).toFixed(2),
          total_amount: total.toFixed(2),
          paid_amount: paid.toFixed(2),
          balance_due: (total - paid).toFixed(2),
          status: paid >= total ? 'paid' : (paid > 0 ? 'partially_paid' : 'sent'),
          notes: body.notes || '',
          created_at: new Date().toISOString()
        };

        db.insert('invoices', newInvoice);
        reply.status(201).send({ data: newInvoice, tenantId });
      });
    }
  });
}

export default invoiceRoutes;
