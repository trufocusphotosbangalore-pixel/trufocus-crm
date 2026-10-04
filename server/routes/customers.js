/**
 * TRUFOCUS STUDIO ERP — CUSTOMER MASTER API FOUNDATION
 * Module: server/routes/customers.js
 * 
 * Provides:
 * - GET /api/v1/customers (Tenant isolated, paginated)
 * - GET /api/v1/customers/:id (Tenant isolated)
 * - POST /api/v1/customers (Tenant isolated, audit logged)
 * - PATCH /api/v1/customers/:id (Tenant isolated, audit logged)
 * - DELETE /api/v1/customers/:id (Soft-delete / archive, audit logged)
 */

import { authenticateRequest, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import db from '../db/client.js';
import auditLogger from '../db/auditLogger.js';
import stagingDb from '../staging/stagingDatabase.js';

// Customer store mirror (when live PostgreSQL is running or in mock test mode)
const customerMemoryStore = new Map();

export async function customerRoutes(fastify, options) {
  // PreHandler for all customer endpoints
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/customers (List customers for tenant)
  fastify.get('/', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;

      return await db.withTenantContext(tenantId, async (client) => {
        if (db.configured && db.pool) {
          const res = await client.query(
            `SELECT * FROM customers WHERE status != 'archived' ORDER BY created_at DESC LIMIT 50`
          );
          return { data: res.rows, count: res.rows.length, tenantId };
        }

        const stagingCustomers = stagingDb.find('customers', c => c.tenant_id === tenantId && c.status !== 'archived');
        const memoryCustomers = Array.from(customerMemoryStore.values()).filter(
          (c) => c.tenant_id === tenantId && c.status !== 'archived'
        );
        const combined = [...stagingCustomers, ...memoryCustomers.filter(m => !stagingCustomers.some(s => s.id === m.id))];
        return { data: combined, count: combined.length, tenantId };
      });
    },
  });

  // 2. GET /api/v1/customers/:id (Get single customer)
  fastify.get('/:id', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_VIEW),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await db.withTenantContext(tenantId, async (client) => {
        if (db.configured && db.pool) {
          const res = await client.query(`SELECT * FROM customers WHERE id = $1`, [id]);
          if (res.rows.length === 0) {
            reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
            return;
          }
          return { data: res.rows[0] };
        }

        const customer = customerMemoryStore.get(id) || stagingDb.findOne('customers', c => c.id === id);
        // Tenant boundary check: If customer belongs to another tenant, return 404 (prevent information disclosure)
        if (!customer || (customer.tenant_id !== tenantId && !req.auth.isSuperAdmin)) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
          return;
        }

        return { data: customer };
      });
    },
  });

  // 3. POST /api/v1/customers (Create new customer)
  fastify.post('/', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_CREATE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      const displayName = body.display_name || body.full_name || body.name;
      const mobile = body.mobile || body.primary_phone || body.phone;

      if (!displayName || !mobile) {
        reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'display_name/full_name and mobile/primary_phone are required fields',
          requestId: req.id,
        });
        return;
      }

      return await db.withTenantContext(tenantId, async (client) => {
        const customerId = crypto.randomUUID();
        const customerCode = body.customer_code || `CUST-${Date.now().toString().slice(-4)}`;

        const newCustomer = {
          id: customerId,
          tenant_id: tenantId, // Strictly assigned from server session
          customer_code: customerCode,
          display_name: displayName,
          full_name: displayName,
          first_name: body.first_name || '',
          last_name: body.last_name || '',
          mobile: mobile,
          primary_phone: mobile,
          alternate_mobile: body.alternate_mobile || body.alternate_phone || '',
          email: body.email || '',
          address: body.address || '',
          city: body.city || '',
          state: body.state || '',
          pincode: body.pincode || '',
          gstin: body.gstin || '',
          notes: body.notes || '',
          status: 'active',
          total_spend: 0.0,
          created_by: req.auth.userId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        if (db.configured && db.pool) {
          await client.query(
            `INSERT INTO customers (id, tenant_id, customer_code, display_name, first_name, last_name, mobile, alternate_mobile, email, address, city, state, pincode, gstin, notes, status, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
            [
              newCustomer.id,
              newCustomer.tenant_id,
              newCustomer.customer_code,
              newCustomer.display_name,
              newCustomer.first_name,
              newCustomer.last_name,
              newCustomer.mobile,
              newCustomer.alternate_mobile,
              newCustomer.email,
              newCustomer.address,
              newCustomer.city,
              newCustomer.state,
              newCustomer.pincode,
              newCustomer.gstin,
              newCustomer.notes,
              newCustomer.status,
              newCustomer.created_by,
            ]
          );
        } else {
          customerMemoryStore.set(newCustomer.id, newCustomer);
        }

        // Audit Log
        await auditLogger.log({
          tenantId,
          userId: req.auth.userId,
          actorEmail: req.auth.email,
          action: 'CUSTOMER_CREATED',
          entityType: 'customers',
          entityId: newCustomer.id,
          correlationId: req.id,
          newValues: newCustomer,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });

        reply.status(201).send({ data: newCustomer });
      });
    },
  });

  // 4. PATCH /api/v1/customers/:id (Update customer)
  fastify.patch('/:id', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_EDIT),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;
      const body = req.body || {};

      return await db.withTenantContext(tenantId, async (client) => {
        let existing = null;

        if (db.configured && db.pool) {
          const res = await client.query(`SELECT * FROM customers WHERE id = $1`, [id]);
          if (res.rows.length === 0) {
            reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
            return;
          }
          existing = res.rows[0];
        } else {
          existing = customerMemoryStore.get(id);
        }

        // Cross-tenant boundary protection
        if (!existing || (existing.tenant_id !== tenantId && !req.auth.isSuperAdmin)) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
          return;
        }

        // Disallow client from mutating tenant_id
        delete body.tenant_id;
        delete body.id;

        const updated = {
          ...existing,
          ...body,
          updated_at: new Date().toISOString(),
          updated_by: req.auth.userId,
        };

        if (db.configured && db.pool) {
          await client.query(
            `UPDATE customers SET display_name = $1, mobile = $2, email = $3, address = $4, notes = $5, updated_at = NOW() WHERE id = $6`,
            [updated.display_name, updated.mobile, updated.email, updated.address, updated.notes, id]
          );
        } else {
          customerMemoryStore.set(id, updated);
        }

        // Audit Log
        await auditLogger.log({
          tenantId,
          userId: req.auth.userId,
          actorEmail: req.auth.email,
          action: 'CUSTOMER_UPDATED',
          entityType: 'customers',
          entityId: id,
          correlationId: req.id,
          oldValues: existing,
          newValues: updated,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });

        return { data: updated };
      });
    },
  });

  // 5. DELETE /api/v1/customers/:id (Soft-delete / Archive)
  fastify.delete('/:id', {
    preHandler: requirePermission(PERMISSIONS.CUSTOMERS_ARCHIVE),
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const { id } = req.params;

      return await db.withTenantContext(tenantId, async (client) => {
        let existing = null;
        if (db.configured && db.pool) {
          const res = await client.query(`SELECT * FROM customers WHERE id = $1`, [id]);
          existing = res.rows[0];
        } else {
          existing = customerMemoryStore.get(id);
        }

        if (!existing || (existing.tenant_id !== tenantId && !req.auth.isSuperAdmin)) {
          reply.status(404).send({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
          return;
        }

        // Non-destructive soft delete: Update status to 'archived'
        if (db.configured && db.pool) {
          await client.query(`UPDATE customers SET status = 'archived', updated_at = NOW() WHERE id = $1`, [id]);
        } else {
          existing.status = 'archived';
          existing.updated_at = new Date().toISOString();
        }

        // Audit Log
        await auditLogger.log({
          tenantId,
          userId: req.auth.userId,
          actorEmail: req.auth.email,
          action: 'CUSTOMER_ARCHIVED',
          entityType: 'customers',
          entityId: id,
          correlationId: req.id,
          oldValues: { status: 'active' },
          newValues: { status: 'archived' },
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });

        return { message: 'Customer successfully archived (non-destructive)', id };
      });
    },
  });
}

export function clearCustomerStore() {
  customerMemoryStore.clear();
}

export default customerRoutes;
