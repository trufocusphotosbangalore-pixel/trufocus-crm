/**
 * TRUFOCUS STUDIO ERP — INVOICES API CLIENT
 * Module: src/api/invoices.ts
 */

import apiClient from './client';

export interface Invoice {
  id: string;
  tenant_id: string;
  customer_id: string;
  work_order_id?: string | null;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  subtotal: string;
  tax_amount: string;
  total_amount: string;
  paid_amount: string;
  balance_due: string;
  status: string;
  notes?: string;
  created_at: string;
}

export interface CreateInvoiceDto {
  customerId: string;
  workOrderId?: string;
  invoiceNumber?: string;
  issueDate?: string;
  dueDate?: string;
  subtotal?: number | string;
  taxAmount?: number | string;
  totalAmount: number | string;
  paidAmount?: number | string;
  notes?: string;
}

export async function getInvoices(): Promise<{ data: Invoice[]; count: number }> {
  return apiClient('/api/v1/invoices');
}

export async function getInvoice(id: string): Promise<{ data: Invoice }> {
  return apiClient(`/api/v1/invoices/${id}`);
}

export async function createInvoice(data: CreateInvoiceDto): Promise<{ data: Invoice }> {
  return apiClient('/api/v1/invoices', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}
