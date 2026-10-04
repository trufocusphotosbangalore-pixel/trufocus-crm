/**
 * TRUFOCUS STUDIO ERP — PHASE 5 STUDIO & PODCAST RESOURCE BOOKING SERVICE
 * Module: server/bookings/bookingService.js
 * 
 * Enforces temporal resource locking and prevents overlapping confirmed bookings:
 * - Studio resources: Studio A, Studio B, Podcast Booth, Cyclorama, Sound Booth
 * - Overlap detection: (start < existing_end) && (end > existing_start) on same resource & date
 * - Concurrency: Allows simultaneous bookings across distinct studio resources
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const BOOKING_RESOURCES = {
  STUDIO_A: 'studio_a_main_stage',
  STUDIO_B: 'studio_b_cyclorama',
  PODCAST_BOOTH: 'podcast_studio_suite',
  EQUIPMENT_SET_1: 'sony_fx3_cinema_kit'
};

export const BOOKING_STATUSES = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED'
};

export class BookingConflictError extends Error {
  constructor(message, conflictingBooking) {
    super(`[BOOKING_CONFLICT_ERROR] ${message}`);
    this.name = 'BookingConflictError';
    this.code = 'RESOURCE_BOOKING_COLLISION';
    this.conflictingBooking = conflictingBooking;
  }
}

export class BookingService {
  constructor(db = stagingDb) {
    this.db = db;
    this.ensureTablesExist();
  }

  ensureTablesExist() {
    if (!this.db.tables.studio_bookings) {
      this.db.tables.studio_bookings = [];
    }
  }

  /**
   * Converts HH:MM time string to minute integer from midnight
   */
  timeToMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
  }

  /**
   * Creates a studio/podcast booking with temporal conflict prevention
   */
  async createBooking({
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
    resourceId,
    bookingDate,
    startTime,
    endTime,
    customerId,
    title = 'Studio Session',
    equipment = []
  }) {
    this.ensureTablesExist();

    if (!tenantId || !resourceId || !bookingDate || !startTime || !endTime) {
      throw new Error('tenantId, resourceId, bookingDate, startTime, and endTime are required');
    }

    const startMin = this.timeToMinutes(startTime);
    const endMin = this.timeToMinutes(endTime);

    if (endMin <= startMin) {
      throw new Error(`Invalid booking duration: endTime (${endTime}) must be after startTime (${startTime})`);
    }

    // 1. Conflict Check: Look for overlapping confirmed bookings on same resource and date
    const existingBookings = this.db.tables.studio_bookings.filter(b => 
      b.tenant_id === tenantId &&
      b.resource_id === resourceId &&
      b.booking_date === bookingDate &&
      b.status === BOOKING_STATUSES.CONFIRMED
    );

    for (const existing of existingBookings) {
      const exStartMin = this.timeToMinutes(existing.start_time);
      const exEndMin = this.timeToMinutes(existing.end_time);

      // Overlap condition: start < existing.end && end > existing.start
      const hasOverlap = startMin < exEndMin && endMin > exStartMin;
      if (hasOverlap) {
        throw new BookingConflictError(
          `Resource '${resourceId}' is already booked on ${bookingDate} between ${existing.start_time} and ${existing.end_time}`,
          existing
        );
      }
    }

    // 2. Insert new Confirmed Booking
    const bookingId = `book-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const bookingRecord = {
      id: bookingId,
      tenant_id: tenantId,
      resource_id: resourceId,
      customer_id: customerId,
      title,
      booking_date: bookingDate,
      start_time: startTime,
      end_time: endTime,
      equipment,
      status: BOOKING_STATUSES.CONFIRMED,
      created_at: new Date().toISOString()
    };

    this.db.tables.studio_bookings.push(bookingRecord);

    return {
      success: true,
      bookingId,
      resourceId,
      bookingDate,
      startTime,
      endTime,
      status: bookingRecord.status
    };
  }

  /**
   * Cancels a booking, freeing the resource
   */
  async cancelBooking(bookingId) {
    this.ensureTablesExist();
    const booking = this.db.tables.studio_bookings.find(b => b.id === bookingId);
    if (!booking) {
      throw new Error(`Booking ${bookingId} not found`);
    }
    booking.status = BOOKING_STATUSES.CANCELLED;
    booking.updated_at = new Date().toISOString();
    return booking;
  }
}

export const bookingService = new BookingService();
export default bookingService;
