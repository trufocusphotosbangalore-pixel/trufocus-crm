/**
 * TRUFOCUS STUDIO ERP — CENTRALIZED API CLIENT
 * Module: src/api/client.ts
 * 
 * Provides:
 * - Base API configuration
 * - Automatic Authorization Header injection via in-memory token
 * - Automatic HttpOnly cookie transmission (credentials: 'include')
 * - Automatic token refresh on 401 with retry
 * - Standardized typed ApiError handling
 * - Zero fallback to browser LocalStorage on network failure
 */

import { getAccessToken, validateAndRestoreSession, setMemoryAccessToken } from '../services/sessionService';

export function setAuthToken(token: string | null) {
  setMemoryAccessToken(token);
}

export function getAuthToken(): string | null {
  return getAccessToken();
}

export function clearAuthToken() {
  setMemoryAccessToken(null);
}

export class ApiError extends Error {
  public code: string;
  public status: number;
  public requestId?: string;
  public details?: any;

  constructor(message: string, status: number = 500, code: string = 'API_ERROR', details?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = details?.requestId;
  }
}

export const API_BASE_URL = typeof window !== 'undefined' && window.location.origin
  ? (window.location.origin.includes(':5173') ? 'http://localhost:3000' : '')
  : '';

interface FetchOptions extends RequestInit {
  retryOn401?: boolean;
}

export async function apiClient<T = any>(
  endpoint: string,
  options: FetchOptions = {}
): Promise<T> {
  const { retryOn401 = true, ...customConfig } = options;
  const token = getAuthToken();

  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    ...(customConfig.headers as Record<string, string> || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config: RequestInit = {
    method: 'GET',
    credentials: 'include',
    ...customConfig,
    headers
  };

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;

  let response: Response;
  try {
    response = await fetch(url, config);
  } catch (err: any) {
    throw new ApiError(
      err?.message || 'Network connection failed. Backend server unavailable.',
      0,
      'NETWORK_FAILURE'
    );
  }

  // Handle 401 Unauthorized with single token refresh retry
  if (response.status === 401 && retryOn401 && !endpoint.includes('/api/v1/auth/')) {
    const refreshRes = await validateAndRestoreSession();
    if (refreshRes.success && refreshRes.accessToken) {
      return apiClient<T>(endpoint, { ...options, retryOn401: false });
    }
  }

  let data: any;
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const errorMsg = data?.message || data?.error || `HTTP error ${response.status}`;
    const errorCode = data?.code || `HTTP_${response.status}`;
    throw new ApiError(errorMsg, response.status, errorCode, data);
  }

  return data as T;
}

export default apiClient;
