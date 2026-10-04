/**
 * TRUFOCUS STUDIO ERP — PAYMENTS API CLIENT
 * Module: src/api/payments.ts
 */

import apiClient from './client';

export interface Payment {
  id: string;
  tenant_id: string;
  customer_id: string;
  work_order_id?: string | null;
  invoice_id?: string | null;
  amount: string;
  payment_mode: string;
  payment_date: string;
  transaction_ref?: string;
  received_by: string;
  status: string;
  notes?: string;
  created_at: string;
}

export interface CreatePaymentDto {
  customerId: string;
  workOrderId?: string;
  invoiceId?: string;
  amount: number | string;
  paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | string;
  paymentDate?: string;
  transactionRef?: string;
  notes?: string;
}

export async function getPayments(): Promise<{ data: Payment[]; count: number }> {
  return apiClient('/api/v1/payments');
}

export async function getPayment(id: string): Promise<{ data: Payment }> {
  return apiClient(`/api/v1/payments/${id}`);
}

export async function createPayment(data: CreatePaymentDto): Promise<{ data: Payment; ledgerId: string }> {
  return apiClient('/api/v1/payments', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}
