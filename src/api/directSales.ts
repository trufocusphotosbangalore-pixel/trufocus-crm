/**
 * TRUFOCUS STUDIO ERP — DIRECT SALES POS API CLIENT
 * Module: src/api/directSales.ts
 */

import apiClient from './client';

export interface DirectSale {
  id: string;
  tenant_id: string;
  customer_id: string;
  invoice_id: string;
  payment_id: string;
  service_type: string;
  amount: string;
  operator_id?: string;
  created_at: string;
}

export interface ProcessDirectSaleDto {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  serviceType: string;
  description?: string;
  amount: number | string;
  paymentMode: 'upi' | 'cash' | 'card' | string;
  reference?: string;
}

export async function getDirectSales(): Promise<{ data: DirectSale[]; count: number }> {
  return apiClient('/api/v1/direct-sales');
}

export async function processDirectSale(data: ProcessDirectSaleDto): Promise<any> {
  return apiClient('/api/v1/direct-sales', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}
