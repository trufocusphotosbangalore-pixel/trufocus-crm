/**
 * TRUFOCUS STUDIO ERP — QUOTATIONS API CLIENT
 * Module: src/api/quotations.ts
 */

import apiClient from './client';

export interface QuotationItem {
  id?: string;
  quotation_id?: string;
  description: string;
  quantity: number;
  unit_price: number | string;
  total_price: number | string;
}

export interface Quotation {
  id: string;
  tenant_id: string;
  enquiry_id?: string | null;
  customer_id?: string | null;
  quotation_number: string;
  client_name: string;
  client_phone?: string | null;
  client_email?: string | null;
  event_title: string;
  event_date?: string | null;
  total_amount: string;
  status: 'draft' | 'sent' | 'accepted' | 'declined' | 'expired';
  valid_until?: string;
  notes?: string;
  items?: QuotationItem[];
  created_at: string;
  updated_at?: string;
}

export interface CreateQuotationDto {
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  enquiryId?: string;
  customerId?: string;
  eventTitle?: string;
  eventDate?: string;
  totalAmount: number | string;
  status?: string;
  validUntil?: string;
  notes?: string;
  items?: {
    description: string;
    quantity: number;
    unitPrice: number | string;
    totalPrice: number | string;
  }[];
}

export async function getQuotations(): Promise<{ data: Quotation[]; count: number }> {
  return apiClient('/api/v1/quotations');
}

export async function getQuotation(id: string): Promise<{ data: Quotation }> {
  return apiClient(`/api/v1/quotations/${id}`);
}

export async function createQuotation(data: CreateQuotationDto): Promise<{ data: Quotation }> {
  return apiClient('/api/v1/quotations', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateQuotation(id: string, updates: Partial<Quotation>): Promise<{ data: Quotation }> {
  return apiClient(`/api/v1/quotations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates)
  });
}
