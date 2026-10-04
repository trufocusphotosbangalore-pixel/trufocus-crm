/**
 * TRUFOCUS STUDIO ERP — CUSTOMERS API CLIENT
 * Module: src/api/customers.ts
 */

import apiClient from './client';

export interface Customer {
  id: string;
  tenant_id: string;
  full_name: string;
  primary_phone: string;
  alternate_phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  status: 'active' | 'inactive' | 'archived';
  created_at: string;
  updated_at?: string;
}

export interface CreateCustomerDto {
  fullName: string;
  primaryPhone: string;
  alternatePhone?: string;
  email?: string;
  address?: string;
  city?: string;
}

export async function getCustomers(): Promise<{ data: Customer[]; count: number }> {
  return apiClient('/api/v1/customers');
}

export async function getCustomer(id: string): Promise<{ data: Customer }> {
  return apiClient(`/api/v1/customers/${id}`);
}

export async function createCustomer(data: CreateCustomerDto): Promise<{ data: Customer }> {
  return apiClient('/api/v1/customers', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateCustomer(id: string, updates: Partial<Customer>): Promise<{ data: Customer }> {
  return apiClient(`/api/v1/customers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates)
  });
}

export async function deleteCustomer(id: string): Promise<{ success: boolean; message: string }> {
  return apiClient(`/api/v1/customers/${id}`, {
    method: 'DELETE'
  });
}
