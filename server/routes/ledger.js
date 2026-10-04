/**
 * TRUFOCUS STUDIO ERP — LEDGER REST API
 * Module: server/routes/ledger.js
 * 
 * Provides:
 * - GET /api/v1/ledger (Tenant isolated, double-entry financial ledger view)
 * - GET /api/v1/ledger/:customerId (Customer specific ledger history)
 */

import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function ledgerRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/ledger
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.LEDGER_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const entries = db.find('ledger_entries');
        return { data: entries, count: entries.length, tenantId };
      });
    }
  });

  // 2. GET /api/v1/ledger/:customerId
  fastify.get('/:customerId', {
    preHandler: requirePermission(PERMISSIONS.LEDGER_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { customerId } = req.params;

      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        // Find all payments by this customer
        const customerPayments = db.find('payments', p => p.customer_id === customerId);
        const paymentIds = new Set(customerPayments.map(p => p.id));

        const entries = db.find('ledger_entries', l => paymentIds.has(l.payment_id));
        return { data: entries, count: entries.length, customerId, tenantId };
      });
    }
  });
}

export default ledgerRoutes;
