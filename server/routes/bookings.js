/**
 * TRUFOCUS STUDIO ERP — BOOKINGS REST API
 * Module: server/routes/bookings.js
 * 
 * Provides:
 * - GET  /api/v1/bookings (Tenant isolated)
 * - POST /api/v1/bookings (Collision validated via BookingService)
 */

import { authenticateRequest } from '../middleware/auth.js';
import bookingService, { BookingConflictError } from '../bookings/bookingService.js';
import stagingDb from '../staging/stagingDatabase.js';

export async function bookingRoutes(fastify, options) {
  fastify.addHook('preHandler', authenticateRequest);

  // 1. GET /api/v1/bookings
  fastify.get('/', {
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      return await stagingDb.withTenantContext(tenantId, 'app_user', async (db) => {
        const bookings = db.find('bookings');
        return { data: bookings, count: bookings.length, tenantId };
      });
    }
  });

  // 2. POST /api/v1/bookings
  fastify.post('/', {
    handler: async (req, reply) => {
      const tenantId = req.auth.tenantId;
      const body = req.body || {};

      try {
        const res = await bookingService.createBooking({
          tenantId,
          resourceId: body.resourceId,
          bookingDate: body.bookingDate,
          startTime: body.startTime,
          endTime: body.endTime,
          customerId: body.customerId,
          notes: body.notes
        });

        reply.status(201).send(res);
      } catch (err) {
        if (err instanceof BookingConflictError) {
          reply.status(409).send({
            code: 'BOOKING_CONFLICT',
            message: err.message,
            conflict: err.conflict
          });
          return;
        }
        reply.status(400).send({
          code: 'BOOKING_ERROR',
          message: err.message
        });
      }
    }
  });
}

export default bookingRoutes;
