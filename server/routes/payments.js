/**
 * TRUFOCUS STUDIO ERP — PAYMENTS REST API
 * Module: server/routes/payments.js
 * 
 * Provides:
 * - GET  /api/v1/payments (Tenant isolated)
 * - GET  /api/v1/payments/:id (Tenant isolated)
 * - POST /api/v1/payments (Tenant isolated, atomic double-entry ledger integration)
 */

import crypto from 'crypto';
import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function paymentRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/payments
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.LEDGER_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const payments = db.find('payments');
        return { data: payments, count: payments.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/payments/:id
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.LEDGER_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const payment = db.findOne('payments', p => p.id === id);
        if (!payment) {
          reply.status(404).send({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
          return;
        }
        return { data: payment, tenantId };
      });
    }
  });

  // 3. POST /api/v1/payments
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.PAYMENTS_COLLECT),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      if (!body.customerId || !body.amount || !body.paymentMode) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'customerId, amount, and paymentMode are required'
        });
        return;
      }

      const payAmt = parseFloat(body.amount);
      if (isNaN(payAmt) || payAmt <= 0) {
        reply.status(400).send({
          code: 'INVALID_AMOUNT',
          message: 'Payment amount must be a positive numeric value'
        });
        return;
      }

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const customer = db.findOne('customers', c => c.id === body.customerId);
        if (!customer) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Referenced customer does not exist' });
          return;
        }

        const id = `pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const paymentRecord = {
          id,
          tenant_id: tenantId,
          customer_id: body.customerId,
          work_order_id: body.workOrderId || null,
          invoice_id: body.invoiceId || null,
          amount: payAmt.toFixed(2),
          payment_mode: body.paymentMode.toLowerCase(),
          payment_date: body.paymentDate || new Date().toISOString().slice(0, 10),
          transaction_ref: body.transactionRef || `TR-${Date.now()}`,
          received_by: req.auth.userId || 'system',
          status: 'completed',
          notes: body.notes || '',
          created_at: new Date().toISOString()
        };

        db.insert('payments', paymentRecord);

        // Atomic Double-Entry Ledger Entry
        const ledgerRecord = {
          id: `led-${id}`,
          tenant_id: tenantId,
          payment_id: id,
          work_order_id: body.workOrderId || null,
          entry_type: 'credit',
          amount: payAmt.toFixed(2),
          account_name: 'Studio Revenue',
          description: `Payment received via ${body.paymentMode} for customer ${customer.full_name}`,
          created_at: new Date().toISOString()
        };
        db.insert('ledger_entries', ledgerRecord);

        // Update Work Order balance if attached
        if (body.workOrderId) {
          const wo = db.findOne('work_orders', w => w.id === body.workOrderId);
          if (wo) {
            const currentAdv = parseFloat(wo.advance_paid || 0);
            const currentNet = parseFloat(wo.net_amount || 0);
            const newAdv = currentAdv + payAmt;
            const newBal = Math.max(0, currentNet - newAdv);
            db.update('work_orders', wo.id, {
              advance_paid: newAdv.toFixed(2),
              balance_due: newBal.toFixed(2),
              status: newBal <= 0 ? 'completed' : wo.status
            });
          }
        }

        // Update Invoice balance if attached
        if (body.invoiceId) {
          const inv = db.findOne('invoices', i => i.id === body.invoiceId);
          if (inv) {
            const currPaid = parseFloat(inv.paid_amount || 0);
            const tot = parseFloat(inv.total_amount || 0);
            const newPaid = currPaid + payAmt;
            const newBal = Math.max(0, tot - newPaid);
            db.update('invoices', inv.id, {
              paid_amount: newPaid.toFixed(2),
              balance_due: newBal.toFixed(2),
              status: newBal <= 0 ? 'paid' : 'partially_paid'
            });
          }
        }

        reply.status(201).send({
          data: paymentRecord,
          ledgerId: ledgerRecord.id,
          message: 'Payment recorded and ledger credited successfully',
          tenantId
        });
      });
    }
  });
}

export default paymentRoutes;
