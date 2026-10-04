/**
 * TRUFOCUS STUDIO ERP — DIRECT SALES REST API
 * Module: server/routes/directSales.js
 * 
 * Provides:
 * - GET  /api/v1/direct-sales (Tenant isolated direct sales history)
 * - POST /api/v1/direct-sales (Process walk-in POS sale via DirectBillingService)
 */

import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import directBillingService from '../billing/directBillingService.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function directSalesRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/direct-sales
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.INVOICES_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const sales = db.find('direct_sales');
        return { data: sales, count: sales.length, tenantId };
      });
    }
  });

  // 2. POST /api/v1/direct-sales
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.INVOICES_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      try {
        const res = await directBillingService.processDirectSale({
          tenantId,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          customerEmail: body.customerEmail,
          serviceType: body.serviceType,
          description: body.description,
          amount: body.amount,
          paymentMode: body.paymentMode || 'upi',
          reference: body.reference,
          operatorId: req.auth.userId
        });

        reply.status(201).send(res);
      } catch (err) {
        reply.status(400).send({
          code: 'DIRECT_BILLING_ERROR',
          message: err.message
        });
      }
    }
  });
}

export default directSalesRoutes;
