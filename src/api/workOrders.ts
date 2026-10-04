/**
 * TRUFOCUS STUDIO ERP — WORK ORDERS API CLIENT
 * Module: src/api/workOrders.ts
 */

import apiClient from './client';

export interface WorkOrder {
  id: string;
  tenant_id: string;
  customer_id: string;
  work_order_number: string;
  project_name: string;
  status: string;
  package_amount: string;
  discount_amount?: string;
  net_amount: string;
  advance_paid: string;
  balance_due: string;
  notes?: string | null;
  events?: any[];
  deliverables?: any[];
  payments?: any[];
  created_at: string;
  updated_at?: string;
}

export interface CreateWorkOrderDto {
  customerId: string;
  projectName: string;
  workOrderNumber?: string;
  packageAmount: number | string;
  discountAmount?: number | string;
  advancePaid?: number | string;
  notes?: string;
  status?: string;
}

export async function getWorkOrders(): Promise<{ data: WorkOrder[]; count: number }> {
  return apiClient('/api/v1/work-orders');
}

export async function getWorkOrder(id: string): Promise<{ data: WorkOrder }> {
  return apiClient(`/api/v1/work-orders/${id}`);
}

export async function createWorkOrder(data: CreateWorkOrderDto): Promise<{ data: WorkOrder }> {
  return apiClient('/api/v1/work-orders', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateWorkOrder(id: string, updates: Partial<WorkOrder>): Promise<{ data: WorkOrder }> {
  return apiClient(`/api/v1/work-orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates)
  });
}

export async function deleteWorkOrder(id: string): Promise<{ success: boolean; message: string }> {
  return apiClient(`/api/v1/work-orders/${id}`, {
    method: 'DELETE'
  });
}
