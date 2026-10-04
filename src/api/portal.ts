/**
 * TRUFOCUS STUDIO ERP — SECURE CUSTOMER PORTAL API CLIENT
 * Module: src/api/portal.ts
 */

import apiClient from './client';

export interface PortalData {
  authenticated: boolean;
  customer: {
    id: string;
    name: string;
    phone: string;
    email?: string;
  } | null;
  workOrder: {
    id: string;
    workOrderNumber: string;
    projectName: string;
    status: string;
    totalAmount: string;
    advancePaid: string;
    balanceDue: string;
  } | null;
  deliverables: {
    id: string;
    name: string;
    status: string;
    dueDate?: string;
  }[];
  events: {
    id: string;
    title: string;
    date?: string;
  }[];
}

export async function getPortalData(token: string): Promise<PortalData> {
  return apiClient(`/api/v1/portal/${token}`);
}

export async function acceptPortalContract(token: string, contractId?: string): Promise<{ success: boolean; message: string }> {
  return apiClient(`/api/v1/portal/${token}/accept`, {
    method: 'POST',
    body: JSON.stringify({ contractId })
  });
}

export async function rejectPortalContract(token: string, contractId?: string, feedback?: string): Promise<{ success: boolean; message: string }> {
  return apiClient(`/api/v1/portal/${token}/reject`, {
    method: 'POST',
    body: JSON.stringify({ contractId, feedback })
  });
}
