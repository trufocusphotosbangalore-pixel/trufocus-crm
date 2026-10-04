/**
 * TRUFOCUS STUDIO ERP — USERS & TEAM API CLIENT
 * Module: src/api/users.ts
 */

import apiClient from './client';

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  role: string;
  membership_id?: string;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface Membership {
  id: string;
  user_id: string;
  tenant_id: string;
  role: string;
  status: string;
  created_at: string;
}

export async function getUsers(): Promise<{ data: User[]; count: number }> {
  return apiClient('/api/v1/users');
}

export async function getUser(id: string): Promise<{ data: User }> {
  return apiClient(`/api/v1/users/${id}`);
}

export async function getMemberships(): Promise<{ data: Membership[]; count: number }> {
  return apiClient('/api/v1/users/memberships');
}

export async function updateUserRole(userId: string, role: string): Promise<{ success: boolean; data: any }> {
  return apiClient(`/api/v1/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role })
  });
}
