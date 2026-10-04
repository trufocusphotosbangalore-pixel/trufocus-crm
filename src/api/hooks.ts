/**
 * TRUFOCUS STUDIO ERP — CENTRALIZED REACT QUERY HOOKS
 * Module: src/api/hooks.ts
 * 
 * Implements:
 * - Centralized Query Keys
 * - Sensible in-memory caching (staleTime: 1 min, gcTime: 10 mins)
 * - Automatic mutation invalidation (customers, orders, invoices, payments, ledger)
 * - Consistent loading, error, and data states
 * - Zero fallback to browser LocalStorage
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as customersApi from './customers';
import * as workOrdersApi from './workOrders';
import * as invoicesApi from './invoices';
import * as paymentsApi from './payments';
import * as ledgerApi from './ledger';
import * as enquiriesApi from './enquiries';
import * as quotationsApi from './quotations';
import * as usersApi from './users';
import * as bookingsApi from './bookings';
import * as portalApi from './portal';
import * as directSalesApi from './directSales';

// ─── QUERY KEYS ───────────────────────────────────────────────────────────────
export const QUERY_KEYS = {
  CUSTOMERS: ['customers'],
  CUSTOMER: (id: string) => ['customers', id],
  WORK_ORDERS: ['work-orders'],
  WORK_ORDER: (id: string) => ['work-orders', id],
  INVOICES: ['invoices'],
  INVOICE: (id: string) => ['invoices', id],
  PAYMENTS: ['payments'],
  PAYMENT: (id: string) => ['payments', id],
  LEDGER: ['ledger'],
  CUSTOMER_LEDGER: (id: string) => ['ledger', 'customer', id],
  ENQUIRIES: ['enquiries'],
  ENQUIRY: (id: string) => ['enquiries', id],
  QUOTATIONS: ['quotations'],
  QUOTATION: (id: string) => ['quotations', id],
  USERS: ['users'],
  USER: (id: string) => ['users', id],
  MEMBERSHIPS: ['memberships'],
  BOOKINGS: ['bookings'],
  PORTAL: (token: string) => ['portal', token],
  DIRECT_SALES: ['direct-sales']
};

const DEFAULT_STALE_TIME = 60 * 1000; // 1 minute fresh in memory
const DEFAULT_GC_TIME = 10 * 60 * 1000; // 10 minutes cache retention

// ─── CUSTOMER HOOKS ──────────────────────────────────────────────────────────
export function useCustomers() {
  return useQuery({
    queryKey: QUERY_KEYS.CUSTOMERS,
    queryFn: customersApi.getCustomers,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.CUSTOMER(id),
    queryFn: () => customersApi.getCustomer(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: customersApi.createCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CUSTOMERS });
    }
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<customersApi.Customer> }) =>
      customersApi.updateCustomer(id, data),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CUSTOMERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CUSTOMER(vars.id) });
    }
  });
}

// ─── WORK ORDER HOOKS ────────────────────────────────────────────────────────
export function useWorkOrders() {
  return useQuery({
    queryKey: QUERY_KEYS.WORK_ORDERS,
    queryFn: workOrdersApi.getWorkOrders,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useWorkOrder(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.WORK_ORDER(id),
    queryFn: () => workOrdersApi.getWorkOrder(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: workOrdersApi.createWorkOrder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CUSTOMERS });
    }
  });
}

export function useUpdateWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<workOrdersApi.WorkOrder> }) =>
      workOrdersApi.updateWorkOrder(id, data),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDER(vars.id) });
    }
  });
}

export function useDeleteWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: workOrdersApi.deleteWorkOrder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDERS });
    }
  });
}

// ─── INVOICE HOOKS ───────────────────────────────────────────────────────────
export function useInvoices() {
  return useQuery({
    queryKey: QUERY_KEYS.INVOICES,
    queryFn: invoicesApi.getInvoices,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useInvoice(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.INVOICE(id),
    queryFn: () => invoicesApi.getInvoice(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: invoicesApi.createInvoice,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INVOICES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDERS });
    }
  });
}

// ─── PAYMENT & LEDGER HOOKS ──────────────────────────────────────────────────
export function usePayments() {
  return useQuery({
    queryKey: QUERY_KEYS.PAYMENTS,
    queryFn: paymentsApi.getPayments,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function usePayment(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.PAYMENT(id),
    queryFn: () => paymentsApi.getPayment(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreatePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: paymentsApi.createPayment,
    onSuccess: () => {
      // Invalidate all interconnected financial queries
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PAYMENTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INVOICES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.WORK_ORDERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.LEDGER });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CUSTOMERS });
    }
  });
}

export function useLedger() {
  return useQuery({
    queryKey: QUERY_KEYS.LEDGER,
    queryFn: ledgerApi.getLedger,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useCustomerLedger(customerId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.CUSTOMER_LEDGER(customerId),
    queryFn: () => ledgerApi.getCustomerLedger(customerId),
    enabled: Boolean(customerId),
    staleTime: DEFAULT_STALE_TIME
  });
}

// ─── ENQUIRIES & QUOTATIONS HOOKS ────────────────────────────────────────────
export function useEnquiries() {
  return useQuery({
    queryKey: QUERY_KEYS.ENQUIRIES,
    queryFn: enquiriesApi.getEnquiries,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useCreateEnquiry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: enquiriesApi.createEnquiry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ENQUIRIES });
    }
  });
}

export function useUpdateEnquiry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<enquiriesApi.Enquiry> }) =>
      enquiriesApi.updateEnquiry(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ENQUIRIES });
    }
  });
}

export function useQuotations() {
  return useQuery({
    queryKey: QUERY_KEYS.QUOTATIONS,
    queryFn: quotationsApi.getQuotations,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useQuotation(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.QUOTATION(id),
    queryFn: () => quotationsApi.getQuotation(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateQuotation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: quotationsApi.createQuotation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.QUOTATIONS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ENQUIRIES });
    }
  });
}

export function useUpdateQuotation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<quotationsApi.Quotation> }) =>
      quotationsApi.updateQuotation(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.QUOTATIONS });
    }
  });
}

// ─── USER & MEMBERSHIP HOOKS ─────────────────────────────────────────────────
export function useUsers() {
  return useQuery({
    queryKey: QUERY_KEYS.USERS,
    queryFn: usersApi.getUsers,
    staleTime: DEFAULT_STALE_TIME,
    gcTime: DEFAULT_GC_TIME
  });
}

export function useUser(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.USER(id),
    queryFn: () => usersApi.getUser(id),
    enabled: Boolean(id),
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useMemberships() {
  return useQuery({
    queryKey: QUERY_KEYS.MEMBERSHIPS,
    queryFn: usersApi.getMemberships,
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      usersApi.updateUserRole(userId, role),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.USERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.MEMBERSHIPS });
    }
  });
}

// ─── BOOKINGS & PORTAL HOOKS ─────────────────────────────────────────────────
export function useBookings() {
  return useQuery({
    queryKey: QUERY_KEYS.BOOKINGS,
    queryFn: bookingsApi.getBookings,
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: bookingsApi.createBooking,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.BOOKINGS });
    }
  });
}

export function usePortalData(token: string) {
  return useQuery({
    queryKey: QUERY_KEYS.PORTAL(token),
    queryFn: () => portalApi.getPortalData(token),
    enabled: Boolean(token),
    staleTime: 30 * 1000 // 30 seconds for portal
  });
}

export function useAcceptPortalContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contractId }: { token: string; contractId?: string }) =>
      portalApi.acceptPortalContract(token, contractId),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PORTAL(vars.token) });
    }
  });
}

export function useRejectPortalContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contractId, feedback }: { token: string; contractId?: string; feedback?: string }) =>
      portalApi.rejectPortalContract(token, contractId, feedback),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PORTAL(vars.token) });
    }
  });
}

// ─── DIRECT SALES HOOKS ──────────────────────────────────────────────────────
export function useDirectSales() {
  return useQuery({
    queryKey: QUERY_KEYS.DIRECT_SALES,
    queryFn: directSalesApi.getDirectSales,
    staleTime: DEFAULT_STALE_TIME
  });
}

export function useCreateDirectSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: directSalesApi.processDirectSale,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DIRECT_SALES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INVOICES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PAYMENTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.LEDGER });
    }
  });
}
