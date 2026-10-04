/**
 * TRUFOCUS STUDIO ERP — SECURE CUSTOMER PORTAL REST API
 * Module: server/routes/portal.js
 * 
 * Provides:
 * - GET  /api/v1/portal/:token (Public token-based authentication)
 * - POST /api/v1/portal/:token/accept (Accept contract / review)
 * - POST /api/v1/portal/:token/reject (Reject contract / request modifications)
 */

import portalSecurityService, { CONTRACT_STATUSES } from '../portal/portalSecurityService.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function portalRoutes(fastify, options) {
  // Public token authentication (No session cookie required; uses raw hashed token)

  // 1. GET /api/v1/portal/:token
  fastify.get('/:token', async (req, reply) => {
    const { token } = req.params;

    const auth = await portalSecurityService.verifyPortalToken(token);
    if (!auth.authenticated) {
      reply.status(401).send({
        code: auth.error || 'UNAUTHORIZED_PORTAL_ACCESS',
        message: 'Invalid, expired, or revoked customer portal access token'
      });
      return;
    }

    // Load customer, order, and contract scoped strictly to this portal record
    const { customerId, workOrderId, tenantId } = auth;
    return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
      const customer = db.findOne('customers', c => c.id === customerId);
      const workOrder = db.findOne('work_orders', w => w.id === workOrderId);
      const deliverables = db.find('work_order_deliverables', d => d.work_order_id === workOrderId);
      const events = db.find('work_order_events', e => e.work_order_id === workOrderId);

      // Sanitize internal details: strictly return customer-facing view
      return {
        authenticated: true,
        customer: customer ? {
          id: customer.id,
          name: customer.full_name,
          phone: customer.primary_phone,
          email: customer.email
        } : null,
        workOrder: workOrder ? {
          id: workOrder.id,
          workOrderNumber: workOrder.work_order_number,
          projectName: workOrder.project_name,
          status: workOrder.status,
          totalAmount: workOrder.net_amount,
          advancePaid: workOrder.advance_paid,
          balanceDue: workOrder.balance_due
        } : null,
        deliverables: deliverables.map(d => ({
          id: d.id,
          name: d.deliverable_type,
          status: d.status,
          dueDate: d.due_date
        })),
        events: events.map(e => ({
          id: e.id,
          title: e.event_title,
          date: e.event_date
        }))
      };
    });
  });

  // 2. POST /api/v1/portal/:token/accept
  fastify.post('/:token/accept', async (req, reply) => {
    const { token } = req.params;
    const body = req.body || {};

    const auth = await portalSecurityService.verifyPortalToken(token);
    if (!auth.authenticated) {
      reply.status(401).send({ code: 'UNAUTHORIZED_PORTAL_ACCESS', message: 'Unauthorized portal token' });
      return;
    }

    const res = await portalSecurityService.updateContractStatus({
      contractId: body.contractId || `cnt-${auth.workOrderId}`,
      newStatus: CONTRACT_STATUSES.ACCEPTED,
      actorIp: req.ip
    });

    return {
      success: true,
      message: 'Contract / Quotation accepted successfully',
      data: res
    };
  });

  // 3. POST /api/v1/portal/:token/reject
  fastify.post('/:token/reject', async (req, reply) => {
    const { token } = req.params;
    const body = req.body || {};

    const auth = await portalSecurityService.verifyPortalToken(token);
    if (!auth.authenticated) {
      reply.status(401).send({ code: 'UNAUTHORIZED_PORTAL_ACCESS', message: 'Unauthorized portal token' });
      return;
    }

    const res = await portalSecurityService.updateContractStatus({
      contractId: body.contractId || `cnt-${auth.workOrderId}`,
      newStatus: CONTRACT_STATUSES.REJECTED,
      actorIp: req.ip
    });

    return {
      success: true,
      message: 'Contract / Quotation rejected with feedback',
      data: res
    };
  });
}

export default portalRoutes;
