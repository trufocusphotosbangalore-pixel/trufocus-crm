import { 
  signOut as firebaseSignOut, 
  sendPasswordResetEmail, 
  updatePassword as firebaseUpdatePassword,
  signInWithEmailAndPassword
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
import { setAuthenticatedSession, terminateSession } from '@/services/sessionService'

export async function signIn(
  email: string,
  password: string,
  _customProfile?: Partial<Profile>
): Promise<ApiResponse<Profile>> {
  const cleanEmail = (email || '').trim().toLowerCase()
  if (!cleanEmail || !password) {
    return { data: null, error: 'Email and password are required.' }
  }

  // 1. Authoritative Backend Authentication API
  try {
    const res = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ email: cleanEmail, password }),
    })

    const result = await res.json()

    if (res.ok && result.success && result.profile) {
      const serverProfile = result.profile
      const mappedProfile: Profile = {
        id: serverProfile.id,
        email: serverProfile.email,
        full_name: serverProfile.full_name || 'Studio User',
        avatar_url: serverProfile.avatar_url || null,
        role: serverProfile.role === 'tenant_owner' ? 'admin' : (serverProfile.role || 'photographer'),
        workspace_role: serverProfile.role || 'staff',
        role_id: serverProfile.role || 'staff',
        role_name: serverProfile.role || 'Staff Member',
        system_role: serverProfile.role || 'staff',
        job_roles: [],
        module_access: {},
        company: 'Trufocus Photography',
        phone: null,
        is_active: serverProfile.status === 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_by: null,
        deleted_at: null,
      }

      setAuthenticatedSession(mappedProfile, result.accessToken)
      return { data: mappedProfile, error: null }
    }

    if (!res.ok) {
      return {
        data: null,
        error: result.error || 'Authentication failed. Please verify your credentials.',
      }
    }
  } catch (backendErr) {
    console.warn('[Auth] Primary backend sign-in attempt encountered network error, trying fallback:', backendErr)
  }

  // 2. Standard Firebase Client SDK Fallback (Strictly credential-verified, NO hardcoded passwords)
  try {
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password)
    if (cred.user) {
      const userProfile = await getProfile(cred.user.uid, cred.user.email ?? cleanEmail)
      if (userProfile) {
        return { data: userProfile, error: null }
      }
    }
  } catch (firebaseErr: any) {
    console.warn('[Firebase Auth] Firebase sign in error:', firebaseErr.message)
  }

  return {
    data: null,
    error: 'Invalid email or password. Please verify your credentials.',
  }
}

export async function signOut(): Promise<ApiResponse<null>> {
  try {
    await terminateSession()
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
  try {
    const profSnap = await getDoc(doc(db, 'profiles', userId))
    if (profSnap.exists()) {
      return profSnap.data() as Profile
    }

    if (email) {
      const q = query(collection(db, 'profiles'), where('email', '==', email.toLowerCase()))
      const snap = await getDocs(q)
      if (!snap.empty) {
        return snap.docs[0].data() as Profile
      }
    }
  } catch (e) {
    console.warn('[Firebase] getProfile error:', e)
  }
  return null
}
