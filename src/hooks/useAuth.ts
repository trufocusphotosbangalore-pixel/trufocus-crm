import { useEffect, useState, useCallback, createContext, useContext, useRef } from 'react'
import * as authService from '@/services/authService'
import * as sessionService from '@/services/sessionService'
import type { AuthContextValue, Profile } from '@/types/auth'
import { setActiveRoleId } from '@/services/permissionService'
import { clearCrewSession } from '@/services/crewSessionService'
import { isRevokedBackdoorProfileId } from '@/utils/revokedProfiles'

// ─── Session Storage Persistence Helpers ──────────────────────────────────────

const CRM_SESSION_STORAGE_KEY = 'trufocus_active_crm_session_v1'

export function saveSessionProfile(profile: Profile) {
  try {
    localStorage.setItem(CRM_SESSION_STORAGE_KEY, JSON.stringify(profile))
  } catch (e) {
    console.warn('[AUTH] Failed to persist CRM session profile:', e)
  }
}

export function getSavedSessionProfile(): Profile | null {
  if (sessionService.isIntentionallyLoggedOut()) return null
  try {
    const raw = localStorage.getItem(CRM_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && parsed.id) {
      return parsed as Profile
    }
    return null
  } catch {
    return null
  }
}

export function clearSavedSessionProfile() {
  try {
    localStorage.removeItem(CRM_SESSION_STORAGE_KEY)
  } catch {}
}

// Sessions saved under ids created by the removed login backdoor were never
// verified, so they are dropped (see utils/revokedProfiles).
function isRevokedBackdoorProfile(profile: Profile | null | undefined): boolean {
  return isRevokedBackdoorProfileId(profile?.id)
}

// ─── Context ─────────────────────────────────────────────────────────────────

export const AuthContext = createContext<AuthContextValue | null>(null)

// ─── Provider hook (used in AuthProvider component) ───────────────────────────

export function useAuthProvider(): AuthContextValue {
  // Check if user intentionally logged out or has a valid stored session vault
  const isLoggedOut = sessionService.isIntentionallyLoggedOut()
  const initialVault = isLoggedOut ? null : sessionService.getStoredVault()
  let initialProfile = isLoggedOut
    ? null
    : initialVault?.cachedProfile || getSavedSessionProfile()

  // Force anyone still holding a session from the removed backdoor to sign in again.
  if (isRevokedBackdoorProfile(initialProfile) || isRevokedBackdoorProfile(getSavedSessionProfile())) {
    console.warn('[AUTH] Discarding unverified legacy session; please sign in again.')
    clearSavedSessionProfile()
    sessionService.clearStoredVault()
    initialProfile = null
  }

  const [user, setUser] = useState<Profile | null>(() => initialProfile)
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    sessionService.getAccessToken()
  )
  const [sessionState, setSessionState] = useState<
    'authenticated' | 'unauthenticated' | 'restoring' | 'expired'
  >(() => (initialProfile ? 'authenticated' : 'unauthenticated'))
  const [isLoading, setIsLoading] = useState<boolean>(false)

  const isRestoringRef = useRef(false)
  const isLoggingOutRef = useRef(isLoggedOut)
  const hasExplicitlyAuthenticatedRef = useRef(Boolean(initialProfile))

  /** Apply profile & session credentials to state */
  const applyAuthenticatedUser = useCallback((profile: Profile, token: string | null) => {
    isLoggingOutRef.current = false
    hasExplicitlyAuthenticatedRef.current = true
    sessionService.clearIntentionalLogoutFlag()
    setUser(profile)
    setAccessToken(token)
    setSessionState('authenticated')
    setIsLoading(false)
    saveSessionProfile(profile)

    const activeRole = profile.role_id || profile.workspace_role || profile.role
    if (activeRole) {
      setActiveRoleId(activeRole)
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('trufocus_permissions_updated'))
    }
  }, [])

  /** Clear all authentication credentials and cached permissions from state */
  const applyUnauthenticated = useCallback(() => {
    hasExplicitlyAuthenticatedRef.current = false
    setUser(null)
    setAccessToken(null)
    setSessionState('unauthenticated')
    setIsLoading(false)
    clearSavedSessionProfile()
    sessionService.clearStoredVault()
    clearCrewSession()
  }, [])

  /** Validate and restore session on page refresh or startup */
  const restoreSession = useCallback(async () => {
    // Never restore session if intentional logout occurred or logout is in progress
    if (isLoggingOutRef.current || sessionService.isIntentionallyLoggedOut()) {
      applyUnauthenticated()
      return
    }
    if (isRestoringRef.current) return
    isRestoringRef.current = true

    try {
      const vault = sessionService.getStoredVault()
      const savedProf = getSavedSessionProfile()
      if (!vault && !savedProf) {
        if (!hasExplicitlyAuthenticatedRef.current) {
          applyUnauthenticated()
        }
        return
      }

      const result = await sessionService.validateAndRestoreSession()
      // Re-check logout guard after async call
      if (isLoggingOutRef.current || sessionService.isIntentionallyLoggedOut()) {
        applyUnauthenticated()
        return
      }

      if (result.success && result.profile) {
        applyAuthenticatedUser(result.profile, result.accessToken)
      } else if (!hasExplicitlyAuthenticatedRef.current) {
        applyUnauthenticated()
      }
    } catch (err) {
      console.warn('[AUTH] Error during session restoration:', err)
      if (isLoggingOutRef.current || sessionService.isIntentionallyLoggedOut()) {
        applyUnauthenticated()
        return
      }
      const fallback = sessionService.getStoredVault()
      if (fallback?.cachedProfile && new Date(fallback.expiresAt).getTime() > Date.now()) {
        applyAuthenticatedUser(fallback.cachedProfile, null)
      } else if (!hasExplicitlyAuthenticatedRef.current) {
        applyUnauthenticated()
      }
    } finally {
      setIsLoading(false)
      isRestoringRef.current = false
    }
  }, [applyAuthenticatedUser, applyUnauthenticated])

  // Initial session validation on mount
  useEffect(() => {
    if (!sessionService.isIntentionallyLoggedOut()) {
      restoreSession()
    } else {
      applyUnauthenticated()
    }
  }, [restoreSession, applyUnauthenticated])

  // Periodic automatic token refresh (every 5 minutes)
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        user &&
        sessionState === 'authenticated' &&
        !isLoggingOutRef.current &&
        !sessionService.isIntentionallyLoggedOut()
      ) {
        sessionService.validateAndRestoreSession().then((res) => {
          if (isLoggingOutRef.current || sessionService.isIntentionallyLoggedOut()) {
            applyUnauthenticated()
            return
          }
          if (res.success && res.accessToken) {
            setAccessToken(res.accessToken)
          } else if (
            res.reason === 'SESSION_EXPIRED' ||
            res.reason === 'SESSION_REVOKED' ||
            res.reason === 'ACCOUNT_DISABLED' ||
            res.reason === 'INTENTIONAL_LOGOUT'
          ) {
            applyUnauthenticated()
          }
        })
      }
    }, sessionService.AUTH_CONFIG.AUTO_REFRESH_CHECK_INTERVAL_MS)

    return () => clearInterval(timer)
  }, [user, sessionState, applyUnauthenticated])

  // Multi-tab synchronization listener
  useEffect(() => {
    const unsubscribeSync = sessionService.onAuthSync((type) => {
      if (type === 'LOGOUT') {
        isLoggingOutRef.current = true
        sessionService.markIntentionalLogout()
        applyUnauthenticated()
      } else if (type === 'LOGIN') {
        isLoggingOutRef.current = false
        sessionService.clearIntentionalLogoutFlag()
        restoreSession()
      }
    })

    return () => unsubscribeSync()
  }, [applyUnauthenticated, restoreSession])

  const signIn = useCallback(
    async (email: string, password: string, customProfile?: Partial<Profile>) => {
      // Clear any previous logout state before authenticating
      isLoggingOutRef.current = false
      sessionService.clearIntentionalLogoutFlag()

      const result = await authService.signIn(email, password, customProfile)
      if (result.error) throw new Error(result.error)
      if (!result.data) throw new Error('No user profile returned.')
      if (isRevokedBackdoorProfile(result.data)) {
        throw new Error('This account is not linked to a team record. Please contact the studio owner.')
      }

      // Create persistent session with refresh & access tokens
      const session = await sessionService.createSession(result.data)
      applyAuthenticatedUser(session.profile, session.accessToken)
    },
    [applyAuthenticatedUser]
  )

  const signOut = useCallback(async () => {
    // 1. Mark intentional logout & clear auth state synchronously (NEVER set isLoading=true on logout)
    isLoggingOutRef.current = true
    hasExplicitlyAuthenticatedRef.current = false
    sessionService.markIntentionalLogout()
    applyUnauthenticated()

    // 2. Terminate session cookies/vaults and sign out from backend providers
    try {
      await authService.signOut()
    } catch (err) {
      console.warn('[AUTH] Non-critical error during backend signOut:', err)
    } finally {
      // Ensure state remains cleanly unauthenticated
      applyUnauthenticated()
    }
  }, [applyUnauthenticated])

  const refreshSession = useCallback(async (): Promise<boolean> => {
    if (isLoggingOutRef.current || sessionService.isIntentionallyLoggedOut()) {
      applyUnauthenticated()
      return false
    }
    try {
      const res = await sessionService.validateAndRestoreSession()
      if (res.success && res.profile) {
        applyAuthenticatedUser(res.profile, res.accessToken)
        return true
      }
      applyUnauthenticated()
      return false
    } catch {
      applyUnauthenticated()
      return false
    }
  }, [applyAuthenticatedUser, applyUnauthenticated])

  const resetPassword = useCallback(async (email: string) => {
    const result = await authService.resetPasswordForEmail(email)
    if (result.error) throw new Error(result.error)
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    const result = await authService.updatePassword(password)
    if (result.error) throw new Error(result.error)
  }, [])

  // Derived state fields for centralized authentication consumers
  const currentUser = user
  const userId = user?.id || null
  const userName = user?.full_name || (user?.email ? user.email.split('@')[0] : null)
  const userEmail = user?.email || null
  const role = user?.role_id || user?.workspace_role || user?.role || null
  const department = sessionService.deriveDepartment(user)
  const permissions = user?.module_access || null
  const isAuthenticated =
    !!user &&
    sessionState === 'authenticated' &&
    !isLoggingOutRef.current &&
    !sessionService.isIntentionallyLoggedOut()

  return {
    user,
    currentUser,
    userId,
    userName,
    userEmail,
    role,
    department,
    permissions,
    accessToken,
    sessionState,
    isLoading,
    isAuthenticated,
    signIn,
    signOut,
    resetPassword,
    updatePassword,
    refreshSession,
  }
}

// ─── Consumer hook ────────────────────────────────────────────────────────────

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
