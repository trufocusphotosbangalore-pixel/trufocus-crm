/**
 * Centralized Session & Authentication Service
 * Secure, production-ready authentication architecture:
 * - Server-minted JWT Access Tokens (15m lifetime)
 * - Server-controlled, rotated Refresh Tokens via genuine HttpOnly cookies
 * - Multi-tab synchronization via BroadcastChannel
 * - Zero storage of passwords, refresh tokens, or secrets in browser LocalStorage
 */

import type { Profile } from '@/types/auth'

export const AUTH_CONFIG = {
  /** Access Token lifetime in ms (15 minutes) */
  ACCESS_TOKEN_LIFETIME_MS: 15 * 60 * 1000,
  /** Refresh Token / Session lifetime in ms (7 days) */
  REFRESH_TOKEN_LIFETIME_MS: 7 * 24 * 60 * 60 * 1000,
  /** Auto refresh check interval (5 minutes) */
  AUTO_REFRESH_CHECK_INTERVAL_MS: 5 * 60 * 1000,
  /** Storage key for non-sensitive cached UI profile (NO passwords, NO tokens) */
  PROFILE_CACHE_KEY: 'trufocus_cached_profile_v3',
  /** BroadcastChannel name for multi-tab auth sync */
  AUTH_CHANNEL_NAME: 'trufocus_auth_channel_v1',
  /** API Base URL */
  API_BASE_URL: '',
}

export interface StoredVaultData {
  sessionId: string
  userId: string
  userEmail: string
  cachedProfile: Profile
  createdAt: string
  expiresAt: string
}

// In-memory access token cache (Strictly in JavaScript memory, inaccessible to XSS)
let MEMORY_ACCESS_TOKEN: string | null = null
let MEMORY_TOKEN_EXPIRY: number = 0
let MEMORY_CURRENT_USER: Profile | null = null

export function setMemoryAccessToken(token: string | null) {
  MEMORY_ACCESS_TOKEN = token
}

// ─── Multi-Tab Synchronization ────────────────────────────────────────────────

let authBroadcastChannel: BroadcastChannel | null = null
try {
  if (typeof BroadcastChannel !== 'undefined') {
    authBroadcastChannel = new BroadcastChannel(AUTH_CONFIG.AUTH_CHANNEL_NAME)
  }
} catch {}

export function broadcastAuthEvent(type: 'LOGIN' | 'LOGOUT' | 'REFRESH', payload?: any) {
  if (authBroadcastChannel) {
    try {
      authBroadcastChannel.postMessage({ type, payload, timestamp: Date.now() })
    } catch {}
  }
  try {
    localStorage.setItem('trufocus_auth_sync_ping', `${type}_${Date.now()}`)
  } catch {}
}

export function onAuthSync(callback: (type: string, payload: any) => void): () => void {
  const handleMessage = (event: MessageEvent) => {
    if (event.data && event.data.type) {
      callback(event.data.type, event.data.payload)
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === 'trufocus_auth_sync_ping' && event.newValue) {
      const type = event.newValue.split('_')[0]
      callback(type, null)
    }
  }

  if (authBroadcastChannel) {
    authBroadcastChannel.addEventListener('message', handleMessage)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage)
  }

  return () => {
    if (authBroadcastChannel) {
      authBroadcastChannel.removeEventListener('message', handleMessage)
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage)
    }
  }
}

// ─── Department Mapper ────────────────────────────────────────────────────────

export function deriveDepartment(profile: Profile | null | undefined): string {
  if (!profile) return 'General'
  const role = (profile.role_id || profile.workspace_role || profile.role || '').toLowerCase()
  if (role === 'owner' || role === 'administrator' || role === 'admin' || role === 'manager') {
    return 'Management'
  }
  if (role === 'photographer' || role === 'videographer') {
    return 'Production'
  }
  if (role.includes('editor') || role === 'album_designer') {
    return 'Post-Production'
  }
  if (role === 'sales' || role === 'sales_executive') {
    return 'Sales & Marketing'
  }
  if (role === 'finance') {
    return 'Finance & Accounts'
  }
  if (role === 'client_manager' || role === 'client_coordinator') {
    return 'Client Relations'
  }
  return 'General Operations'
}

// ─── Non-Sensitive Profile Storage (UI Presentation Only) ─────────────────────

export function getCachedProfile(): Profile | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(AUTH_CONFIG.PROFILE_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && parsed.id ? (parsed as Profile) : null
  } catch {
    return null
  }
}

export function setCachedProfile(profile: Profile | null) {
  if (typeof window === 'undefined') return
  try {
    if (profile) {
      localStorage.setItem(AUTH_CONFIG.PROFILE_CACHE_KEY, JSON.stringify(profile))
    } else {
      localStorage.removeItem(AUTH_CONFIG.PROFILE_CACHE_KEY)
    }
  } catch {}
}

export function getStoredVault(): StoredVaultData | null {
  const profile = getCachedProfile()
  if (!profile) return null
  return {
    sessionId: 'sess_cached',
    userId: profile.id,
    userEmail: profile.email,
    cachedProfile: profile,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  }
}

export function clearStoredVault(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(AUTH_CONFIG.PROFILE_CACHE_KEY)
    localStorage.removeItem('trufocus_auth_vault_v2')
    localStorage.removeItem('trufocus_active_crm_session_v1')
  } catch {}
}

// ─── Authoritative Server-Driven Session Lifecycle ─────────────────────────────

/**
 * Initializes or updates an active authenticated user in frontend memory
 */
export function setAuthenticatedSession(profile: Profile, accessToken: string): void {
  MEMORY_ACCESS_TOKEN = accessToken
  MEMORY_TOKEN_EXPIRY = Date.now() + AUTH_CONFIG.ACCESS_TOKEN_LIFETIME_MS
  MEMORY_CURRENT_USER = profile
  setCachedProfile(profile)
  broadcastAuthEvent('LOGIN', { userId: profile.id })
}

/**
 * Validates and restores the session on application load or browser refresh.
 * Calls authoritative server endpoint /api/v1/auth/refresh with HttpOnly cookie.
 */
export async function validateAndRestoreSession(): Promise<{
  success: boolean
  profile: Profile | null
  accessToken: string | null
  reason?: string
}> {
  // 1. Check valid in-memory token first
  if (
    MEMORY_CURRENT_USER &&
    MEMORY_ACCESS_TOKEN &&
    MEMORY_TOKEN_EXPIRY > Date.now() + 30000
  ) {
    return {
      success: true,
      profile: MEMORY_CURRENT_USER,
      accessToken: MEMORY_ACCESS_TOKEN,
    }
  }

  // 2. Call backend refresh endpoint (browser transparently attaches HttpOnly cookie)
  try {
    const res = await fetch(`${AUTH_CONFIG.API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Accept': 'application/json',
      },
    })

    if (res.ok) {
      const data = await res.json()
      if (data.success && data.accessToken && data.profile) {
        MEMORY_ACCESS_TOKEN = data.accessToken
        MEMORY_TOKEN_EXPIRY = Date.now() + (data.expiresIn ? data.expiresIn * 1000 : AUTH_CONFIG.ACCESS_TOKEN_LIFETIME_MS)
        MEMORY_CURRENT_USER = data.profile
        setCachedProfile(data.profile)

        return {
          success: true,
          profile: data.profile,
          accessToken: data.accessToken,
        }
      }
    }
  } catch (err) {
    console.warn('[SessionService] Server session restoration failed or offline:', err)
  }

  // If server refresh failed, clear memory state
  MEMORY_ACCESS_TOKEN = null
  MEMORY_TOKEN_EXPIRY = 0
  MEMORY_CURRENT_USER = null
  clearStoredVault()

  return {
    success: false,
    profile: null,
    accessToken: null,
    reason: 'NO_VALID_SESSION',
  }
}

/**
 * Explicitly terminates the current session (Logout).
 * Calls server to revoke refresh token and clear HttpOnly cookie.
 */
export async function terminateSession(): Promise<void> {
  try {
    await fetch(`${AUTH_CONFIG.API_BASE_URL}/api/v1/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    })
  } catch (err) {
    console.warn('[SessionService] Logout request error:', err)
  }

  // Clear in-memory state
  MEMORY_ACCESS_TOKEN = null
  MEMORY_TOKEN_EXPIRY = 0
  MEMORY_CURRENT_USER = null

  // Clear non-sensitive caches
  clearStoredVault()

  // Notify other browser tabs
  broadcastAuthEvent('LOGOUT')
}

/** Get currently active in-memory access token */
export function getAccessToken(): string | null {
  if (MEMORY_ACCESS_TOKEN && MEMORY_TOKEN_EXPIRY > Date.now()) {
    return MEMORY_ACCESS_TOKEN
  }
  return null
}
