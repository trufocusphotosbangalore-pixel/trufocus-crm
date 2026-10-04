/**
 * TRUFOCUS STUDIO ERP — ENQUIRIES API CLIENT
 * Module: src/api/enquiries.ts
 */

import apiClient from './client';

export interface Enquiry {
  id: string;
  tenant_id: string;
  customer_id?: string | null;
  name: string;
  phone: string;
  email?: string | null;
  event_type: string;
  event_date?: string | null;
  budget?: string | null;
  status: 'new' | 'contacted' | 'quoted' | 'converted' | 'lost' | string;
  notes?: string;
  source?: string;
  created_at: string;
  updated_at?: string;
}

export interface CreateEnquiryDto {
  name: string;
  phone: string;
  email?: string;
  eventType?: string;
  eventDate?: string;
  budget?: number | string;
  notes?: string;
  source?: string;
  status?: string;
}

export async function getEnquiries(): Promise<{ data: Enquiry[]; count: number }> {
  return apiClient('/api/v1/enquiries');
}

export async function getEnquiry(id: string): Promise<{ data: Enquiry }> {
  return apiClient(`/api/v1/enquiries/${id}`);
}

export async function createEnquiry(data: CreateEnquiryDto): Promise<{ data: Enquiry }> {
  return apiClient('/api/v1/enquiries', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateEnquiry(id: string, updates: Partial<Enquiry>): Promise<{ data: Enquiry }> {
  return apiClient(`/api/v1/enquiries/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates)
  });
}
