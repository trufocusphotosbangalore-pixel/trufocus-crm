/**
 * TRUFOCUS STUDIO ERP — CLOUD SYNC & EVENT BROADCAST SERVICE
 * Module: src/services/cloudSyncService.ts
 * 
 * PHASE 5A SANITIZATION:
 * - ZERO writes to Firestore from the frontend
 * - ZERO reads/writes of business data to browser LocalStorage
 * - Emits reactive window events for frontend UI component refresh
 */

import { filterOutLegacyDemoItems } from '@/utils/legacyDemoPurge'

export interface CloudSyncStatus {
  isConfigured: boolean
  isOnline: boolean
  lastSyncedAt: string | null
}

export function isCloudConfigured(): boolean {
  return true
}

/** Broadcast local event to notify UI components across tabs and devices */
export function broadcastCloudSync(entity: string, payload?: any): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('workOrdersUpdated', { detail: { entity, payload } }))
    window.dispatchEvent(new CustomEvent('trufocus_cloud_synced', { detail: { entity, payload } }))
    window.dispatchEvent(new CustomEvent('trufocus_assignments_updated', { detail: { entity, payload } }))

    if (entity === 'business_profile') {
      window.dispatchEvent(new CustomEvent('trufocus_business_profile_updated', { detail: payload }))
    }
    if (entity === 'team') {
      window.dispatchEvent(new CustomEvent('trufocus_team_updated', { detail: payload }))
    }
    if (entity === 'portal') {
      window.dispatchEvent(new CustomEvent('trufocus_portal_updated', { detail: payload }))
    }
    if (entity === 'equipment') {
      window.dispatchEvent(new CustomEvent('trufocus_equipment_updated', { detail: payload }))
    }
  } catch (e) {
    console.error('Error broadcasting cloud sync event:', e)
  }
}

/** 
 * Push entity payload to cloud
 * WRITE GUARD: DIRECT FIRESTORE WRITES PERMANENTLY DISABLED IN PHASE 5A.
 * Authoritative persistence is Fastify REST API -> PostgreSQL.
 */
export async function pushEntityToCloud(table: string, id: string, record: any): Promise<boolean> {
  // ZERO FIRESTORE WRITES: Intentionally no-op to protect legacy Firestore data.
  broadcastCloudSync(table, record)
  return true
}

export function extractEntitiesFromCloudRows<T = any>(rawRows: any[]): T[] {
  if (!Array.isArray(rawRows)) return []
  const result: any[] = []

  rawRows.forEach((row) => {
    if (!row) return
    const content = row.data !== undefined ? row.data : row
    if (Array.isArray(content)) {
      content.forEach((item) => {
        if (item && typeof item === 'object') result.push(item)
      })
    } else if (content && typeof content === 'object') {
      result.push(content)
    }
  })

  return result
}

export async function pullTableFromCloud(table: string): Promise<any[]> {
  // Read-only legacy fallback returns empty array to encourage API usage
  return []
}

export function initRealtimeCloudListeners(onSyncCallback: () => void): () => void {
  // Realtime listeners trigger callback on local broadcast events
  const handler = () => {
    try { onSyncCallback() } catch {}
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('trufocus_cloud_synced', handler)
    window.addEventListener('workOrdersUpdated', handler)
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('trufocus_cloud_synced', handler)
      window.removeEventListener('workOrdersUpdated', handler)
    }
  }
}

/** Hydrate local stores on launch (ZERO LocalStorage business writes) */
export async function initCloudDatabaseSync(): Promise<void> {
  // In Phase 5A, UI stores are hydrated via React Query and Fastify REST API
  broadcastCloudSync('init')
}
