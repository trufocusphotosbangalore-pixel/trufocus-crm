/**
 * TRUFOCUS STUDIO ERP — FINANCIAL LEDGER API CLIENT
 * Module: src/api/ledger.ts
 */

import apiClient from './client';

export interface LedgerEntry {
  id: string;
  tenant_id: string;
  payment_id: string;
  work_order_id?: string | null;
  entry_type: 'credit' | 'debit';
  amount: string;
  account_name: string;
  description: string;
  created_at: string;
}

export async function getLedger(): Promise<{ data: LedgerEntry[]; count: number }> {
  return apiClient('/api/v1/ledger');
}

export async function getCustomerLedger(customerId: string): Promise<{ data: LedgerEntry[]; count: number }> {
  return apiClient(`/api/v1/ledger/${customerId}`);
}
