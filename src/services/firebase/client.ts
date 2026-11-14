import { initializeApp, getApps, getApp } from 'firebase/app'
import { getAuth, inMemoryPersistence, setPersistence, type Auth } from 'firebase/auth'
import { getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'

export const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string) || 'AIzaSyD4F3O_YKM3xA4TAdExAmGWUeamdJGlnUQ',
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string) || 'trufocus-crm.firebaseapp.com',
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string) || 'trufocus-crm',
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string) || 'trufocus-crm.firebasestorage.app',
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || '914937309335',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string) || '1:914937309335:web:2b981c18408a08bc7de1d2',
}

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig)
export const auth = getAuth(app)

function createSafeFirestore(): Firestore {
  try {
    return initializeFirestore(app, {
      ignoreUndefinedProperties: true,
    })
  } catch {
    return getFirestore(app)
  }
}

export const db = createSafeFirestore()
export const storage = getStorage(app)

let provisioningAuthInstance: Auth | null = null

/**
 * Returns an isolated secondary Firebase Auth instance with in-memory persistence
 * so creating or inviting a new employee never affects the active Administrator session.
 */
export async function getEmployeeProvisioningAuth(): Promise<Auth> {
  if (provisioningAuthInstance) return provisioningAuthInstance
  const existing = getApps().find((a) => a.name === 'TrufocusEmployeeProvisioner')
  const secondaryApp = existing || initializeApp(firebaseConfig, 'TrufocusEmployeeProvisioner')
  const secAuth = getAuth(secondaryApp)
  try {
    await setPersistence(secAuth, inMemoryPersistence)
  } catch {}
  provisioningAuthInstance = secAuth
  return secAuth
}
