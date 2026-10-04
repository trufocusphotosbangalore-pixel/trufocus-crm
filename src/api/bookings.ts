/**
 * TRUFOCUS STUDIO ERP — BOOKINGS API CLIENT
 * Module: src/api/bookings.ts
 */

import apiClient from './client';

export interface Booking {
  id: string;
  tenant_id: string;
  resource_id: string;
  customer_id?: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  notes?: string;
  status: string;
  created_at: string;
}

export interface CreateBookingDto {
  resourceId: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  customerId?: string;
  notes?: string;
}

export async function getBookings(): Promise<{ data: Booking[]; count: number }> {
  return apiClient('/api/v1/bookings');
}

export async function createBooking(data: CreateBookingDto): Promise<any> {
  return apiClient('/api/v1/bookings', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}
