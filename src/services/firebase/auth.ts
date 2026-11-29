import { 
  signInWithEmailAndPassword, 
  signOut as firebaseSignOut, 
  sendPasswordResetEmail, 
  updatePassword as firebaseUpdatePassword,
  type User
} from 'firebase/auth'
import { 
  doc, 
  getDoc, 
  collection, 
  getDocs, 
  query, 
  where 
} from 'firebase/firestore'
import { auth, db } from './client'
import type { ApiResponse } from '@/types/common'
import type { Profile } from '@/types/auth'
import { getDefaultModuleAccessForWorkspaceRole, getCachedUserAccounts, fetchAllEmployeesFromCloud } from '@/services/employeeService'
import { isRevokedBackdoorProfileId } from '@/utils/revokedProfiles'

function mapAccountRoleToUserRole(roleId?: string, systemRole?: string): Profile['role'] {
  const normalized = (roleId || systemRole || '').toLowerCase()
  if (normalized === 'owner' || normalized === 'administrator' || normalized === 'admin' || normalized === 'manager') return 'admin'
  if (normalized === 'sales' || normalized === 'sales_executive') return 'sales'
  if (normalized === 'videographer') return 'videographer'
  if (normalized === 'photo_editor' || normalized === 'video_editor' || normalized === 'editor' || normalized === 'album_designer') return 'editor'
  if (normalized === 'finance') return 'finance'
  return 'photographer'
}

export async function signIn(
  email: string,
  password: string,
  customProfile?: Partial<Profile>
): Promise<ApiResponse<Profile>> {
  const cleanEmail = (email || '').trim().toLowerCase()
  console.log('[Auth] Attempting sign-in for:', cleanEmail)

  // Hard-coded owner/demo logins and shared master passwords were removed:
  // credentials are only checked by Firebase Auth or the server (verify-login).

  // 3. Try Firebase Auth (with fast profile resolution)
  try {
    const cred = await Promise.race([
      signInWithEmailAndPassword(auth, cleanEmail, password),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('FIREBASE_AUTH_SIGNIN_TIMEOUT')), 4000)
      ),
    ])
    if (cred.user) {
      const userProfile = await Promise.race([
        getProfile(cred.user.uid, cred.user.email ?? cleanEmail),
        new Promise<Profile | null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ])
      if (userProfile) {
        return { data: userProfile, error: null }
      }
      // If Firebase Auth succeeded and user exists in user_accounts/team_members, build profile immediately
      let cloudAccounts = getCachedUserAccounts()
      let matchedAcc = cloudAccounts.find(
        (a) => a.email?.toLowerCase() === cleanEmail || a.auth_user_id === cred.user.uid
      )
      if (!matchedAcc) {
        try {
          cloudAccounts = await fetchAllEmployeesFromCloud()
          matchedAcc = cloudAccounts.find(
            (a) => a.email?.toLowerCase() === cleanEmail || a.auth_user_id === cred.user.uid
          )
        } catch {}
      }
      if (matchedAcc) {
        if (matchedAcc.login_enabled === false || matchedAcc.login_method === 'offline') {
          return {
            data: null,
            error: 'Dashboard login is disabled for this offline team member.',
          }
        }
        const wsRole = matchedAcc.workspace_role || matchedAcc.role_id || 'photographer'
        return {
          data: {
            id: matchedAcc.id || cred.user.uid,
            email: matchedAcc.email || cleanEmail,
            full_name: matchedAcc.employee_name || 'Staff Member',
            avatar_url: matchedAcc.profile_photo || null,
            role: mapAccountRoleToUserRole(matchedAcc.role_id, matchedAcc.system_role),
            workspace_role: wsRole,
            role_id: wsRole,
            role_name: matchedAcc.role_name || 'Staff',
            system_role: matchedAcc.system_role || 'staff',
            job_roles: matchedAcc.job_roles || [],
            module_access:
              matchedAcc.module_access || getDefaultModuleAccessForWorkspaceRole(wsRole),
            company: 'Trufocus Photography',
            phone: matchedAcc.mobile || null,
            is_active: matchedAcc.account_status !== 'inactive',
            created_at: matchedAcc.created_at || new Date().toISOString(),
            updated_at: matchedAcc.updated_at || new Date().toISOString(),
            created_by: null,
            deleted_at: null,
          },
          error: null,
        }
      }
    }
  } catch (error: any) {
    console.warn('[Firebase Auth] Firebase sign in error:', error.message)
  }

  // 4. Server-side verify-login + Cached & Cloud accounts check
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 3000)
      const srvRes = await fetch('/api/employees/provision?action=verify-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password }),
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (srvRes.ok) {
        const srvJson = await srvRes.json()
        if (srvJson?.ok && srvJson?.authenticated && srvJson?.employee) {
          const emp = srvJson.employee
          const wsRole = emp.workspace_role || emp.role_id || 'photographer'
          return {
            data: {
              id: emp.id || emp.auth_user_id || 'usr_' + Date.now(),
              email: emp.email || cleanEmail,
              full_name: emp.employee_name || emp.full_name || 'Staff Member',
              avatar_url: emp.profile_photo || null,
              role: mapAccountRoleToUserRole(emp.role_id, emp.system_role),
              workspace_role: wsRole,
              workspace_type: emp.workspace_type || 'crm_operations',
              department: emp.department || 'Operations',
              designation: emp.designation || emp.role_name || 'Staff',
              role_id: wsRole,
              role_name: emp.role_name || 'Staff',
              system_role: emp.system_role || 'staff',
              job_roles: emp.job_roles || [],
              module_access: emp.module_access || getDefaultModuleAccessForWorkspaceRole(wsRole),
              permission_template: emp.permission_template,
              action_permissions: emp.action_permissions,
              data_visibility_scope: emp.data_visibility_scope || 'assigned_records',
              module_data_scopes: emp.module_data_scopes,
              force_password_change: Boolean(emp.force_password_change),
              company: 'Trufocus Photography',
              phone: emp.mobile || null,
              is_active: emp.account_status !== 'inactive',
              created_at: emp.created_at || new Date().toISOString(),
              updated_at: emp.updated_at || new Date().toISOString(),
              created_by: null,
              deleted_at: null,
            },
            error: null,
          }
        }
      }
    } catch {}
  }

  let accounts = getCachedUserAccounts()
  let targetAcc = accounts.find(
    (a) =>
      a.email?.toLowerCase() === cleanEmail ||
      a.username?.toLowerCase() === cleanEmail ||
      a.username?.toLowerCase() === cleanEmail.split('@')[0]
  )
  if (!targetAcc) {
    try {
      accounts = await fetchAllEmployeesFromCloud()
      targetAcc = accounts.find(
        (a) =>
          a.email?.toLowerCase() === cleanEmail ||
          a.username?.toLowerCase() === cleanEmail ||
          a.username?.toLowerCase() === cleanEmail.split('@')[0]
      )
    } catch {}
  }
  if (targetAcc) {
    if (targetAcc.account_status === 'inactive') {
      return {
        data: null,
        error: 'This employee account has been deactivated by the administrator.',
      }
    }
    if (targetAcc.login_enabled === false || targetAcc.login_method === 'offline') {
      return {
        data: null,
        error: 'Dashboard login is disabled for this offline team member.',
      }
    }
    if (targetAcc.workspace_type === 'production_crew' && targetAcc.login_method === 'crew_portal') {
      return {
        data: null,
        error: 'This account is configured for the Production Crew Portal. Please sign in at /crew/login.',
      }
    }
    // Passwords are never checked in the browser: that required every
    // password (and a shared master password) to be downloadable by anyone.
  }

  return {
    data: null,
    error: 'Invalid email or password. Please verify your credentials.',
  }
}

export async function signOut(): Promise<ApiResponse<null>> {
  try {
    await firebaseSignOut(auth)
    return { data: null, error: null }
  } catch (error: any) {
    return { data: null, error: error.message }
  }
}

export async function resetPasswordForEmail(email: string): Promise<ApiResponse<null>> {
  try {
    await sendPasswordResetEmail(auth, email)
    return { data: null, error: null }
  } catch (error: any) {
    return { data: null, error: error.message }
  }
}

export async function updatePassword(newPassword: string): Promise<ApiResponse<null>> {
  try {
    if (!auth.currentUser) throw new Error('No user is currently signed in.')
    await firebaseUpdatePassword(auth.currentUser, newPassword)
    return { data: null, error: null }
  } catch (error: any) {
    return { data: null, error: error.message }
  }
}

export async function getSession() {
  const current = auth.currentUser
  if (!current) return null
  return {
    user: {
      id: current.uid,
      email: current.email,
      user_metadata: {
        full_name: current.displayName,
      }
    }
  }
}

export async function getProfile(userId: string, email?: string): Promise<Profile | null> {
  // Profile documents written by the removed login backdoor are ignored, so a
  // real login resolves to the matching team account instead.
  const isUsable = (id: string, data: Profile | undefined) =>
    Boolean(data) && !isRevokedBackdoorProfileId(id) && !isRevokedBackdoorProfileId(data?.id)
  try {
    if (!isRevokedBackdoorProfileId(userId)) {
      const profSnap = await getDoc(doc(db, 'profiles', userId))
      if (profSnap.exists() && isUsable(profSnap.id, profSnap.data() as Profile)) {
        return profSnap.data() as Profile
      }
    }

    if (email) {
      const q = query(collection(db, 'profiles'), where('email', '==', email.toLowerCase()))
      const snap = await getDocs(q)
      const usable = snap.docs.find((d) => isUsable(d.id, d.data() as Profile))
      if (usable) {
        return usable.data() as Profile
      }
    }
  } catch (e) {
    console.warn('[Firebase] getProfile error:', e)
  }
  return null
}
