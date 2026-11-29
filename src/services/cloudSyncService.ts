import { db, auth } from '@/services/firebase/client'
import {
  collection,
  doc,
  getDocs,
  setDoc,
  onSnapshot
} from 'firebase/firestore'
import { onAuthStateChanged } from 'firebase/auth'
import { fetchAllEmployeesFromCloud } from './employeeService'
import { filterOutLegacyDemoItems } from '@/utils/legacyDemoPurge'

/**
 * Centralized Cloud Database Sync Service (Firebase / Firestore)
 * Handles multi-device cloud persistence for Work Orders, Enquiries, Team Members,
 * Business Profile, Customer Portals, Finance, Post Production, Data Storage,
 * Client Requests, and Settings via Firestore.
 */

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

/** Push entity payload to Firestore DB asynchronously */
export async function pushEntityToCloud(table: string, id: string, record: any): Promise<boolean> {
  try {
    const docRef = doc(db, table, id)
    await setDoc(docRef, {
      id,
      data: record,
      updated_at: new Date().toISOString(),
    }, { merge: true })

    // If pushing a list of entities (such as work orders), also push individual docs so both array & single-doc queries stay in sync
    if (Array.isArray(record)) {
      for (const item of record) {
        if (item && item.id) {
          try {
            const itemDocRef = doc(db, table, item.id)
            await setDoc(itemDocRef, {
              id: item.id,
              data: item,
              updated_at: item.updated_at || new Date().toISOString(),
            }, { merge: true })
          } catch {}
        }
      }
    }

    return true
  } catch (e: any) {
    console.warn(`[CloudSync] Exception writing to collection '${table}':`, e.message || e)
    return false
  }
}

/** Helper to flatten and extract entities from Firestore documents */
export function extractEntitiesFromCloudRows<T = any>(rows: any[]): T[] {
  if (!rows || !Array.isArray(rows)) return []

  const entityMap = new Map<string, T>()

  const putIfNewer = (key: string, item: any) => {
    if (!key || !item) return
    const existing = entityMap.get(key)
    if (!existing) {
      entityMap.set(key, item)
    } else {
      const existingTime = new Date((existing as any).updated_at || (existing as any).created_at || 0).getTime()
      const itemTime = new Date(item.updated_at || item.created_at || 0).getTime()
      if (itemTime >= existingTime) {
        entityMap.set(key, item)
      }
    }
  }

  rows.forEach((row) => {
    if (!row) return
    let content = (row.data !== undefined && row.data !== null) ? row.data : row
    if (typeof content === 'string') {
      try { content = JSON.parse(content) } catch (e) {}
    }

    if (Array.isArray(content)) {
      content.forEach((item: any) => {
        if (item && typeof item === 'object') {
          const key = item.id || item.work_order_number || item.enquiry_number
          if (key) putIfNewer(key, item)
        }
      })
    } else if (content && typeof content === 'object') {
      const mergedObj = { ...row, ...content }
      const key = mergedObj.id || mergedObj.work_order_number || mergedObj.enquiry_number
      if (key && key !== 'main') {
        putIfNewer(key, mergedObj as any)
      }
    }
  })

  return Array.from(entityMap.values())
}

/** Pull all records for a collection from Firestore */
export async function pullTableFromCloud(table: string): Promise<any[] | null> {
  try {
    const colRef = collection(db, table)
    const snapshot = await getDocs(colRef)
    const items: any[] = []
    snapshot.forEach((d) => {
      const data = d.data()
      items.push(data.data !== undefined ? data.data : data)
    })
    return items
  } catch (e: any) {
    console.warn(`[CloudSync] Exception reading collection '${table}':`, e.message || e)
    return null
  }
}

const activeRealtimeCallbacks = new Set<() => void>()
let unsubscribers: Array<() => void> = []

/** Open the Firestore realtime listeners (only while signed in to Firebase). */
function startRealtimeListeners(): void {
  if (unsubscribers.length > 0) return
  {
    const collectionsToListen = ['work_orders', 'enquiries', 'business_profile', 'finance_payments', 'equipment']
    collectionsToListen.forEach((colName) => {
      try {
        const unsub = onSnapshot(collection(db, colName), (snapshot) => {
          if (colName === 'work_orders') {
            try {
              const rawDocs: any[] = []
              snapshot.forEach((d) => {
                const dData = d.data()
                rawDocs.push(dData.data !== undefined ? dData.data : dData)
              })
              const cloudWOs = filterOutLegacyDemoItems(extractEntitiesFromCloudRows(rawDocs))
              if (cloudWOs.length > 0) {
                const localWOsStr = localStorage.getItem('trufocus_crm_work_orders_v1')
                let localWOs: any[] = []
                if (localWOsStr) {
                  try { localWOs = JSON.parse(localWOsStr) } catch (e) {}
                }
                const mergedMap = new Map<string, any>()
                cloudWOs.forEach((w: any) => {
                  const k = w.id || w.work_order_number
                  if (k) mergedMap.set(k, w)
                })
                if (Array.isArray(localWOs)) {
                  localWOs.forEach((w: any) => {
                    const key = w.id || w.work_order_number
                    if (!key) return
                    const cItem = mergedMap.get(key)
                    if (!cItem) {
                      mergedMap.set(key, w)
                    } else {
                      const lTime = new Date(w.updated_at || w.created_at || 0).getTime()
                      const cTime = new Date(cItem.updated_at || cItem.created_at || 0).getTime()
                      if (lTime > cTime) {
                        mergedMap.set(key, w)
                      }
                    }
                  })
                }
                const mergedList = Array.from(mergedMap.values())
                localStorage.setItem('trufocus_crm_work_orders_v1', JSON.stringify(mergedList))
              }
            } catch (err) {
              console.warn('[CloudSync] Realtime local hydration error on work_orders:', err)
            }
          }

          if (colName === 'enquiries') {
            // Pull in web enquiries submitted from the public form while the CRM
            // is open. Only adds ones this device doesn't have; never overwrites
            // or restores anything else (full merging happens on startup sync).
            try {
              const rawDocs: any[] = []
              snapshot.forEach((d) => {
                if (!d.id.startsWith('enq-pub-')) return
                const dData = d.data()
                rawDocs.push(dData.data !== undefined ? dData.data : dData)
              })
              const webEnquiries = extractEntitiesFromCloudRows(rawDocs)
              if (webEnquiries.length > 0) {
                const localStr = localStorage.getItem('trufocus_crm_enquiries_v1')
                let localEnqs: any[] = []
                if (localStr) {
                  try { localEnqs = JSON.parse(localStr) } catch (e) {}
                }
                if (!Array.isArray(localEnqs)) localEnqs = []
                const knownIds = new Set(localEnqs.map((e: any) => e?.id).filter(Boolean))
                const fresh = webEnquiries.filter((e: any) => e?.id && !knownIds.has(e.id))
                if (fresh.length > 0) {
                  localStorage.setItem('trufocus_crm_enquiries_v1', JSON.stringify([...fresh, ...localEnqs]))
                  window.dispatchEvent(new CustomEvent('enquiriesUpdated'))
                }
              }
            } catch (err) {
              console.warn('[CloudSync] Realtime local hydration error on enquiries:', err)
            }
          }

          if (colName === 'equipment') {
            try {
              const rawDocs: any[] = []
              snapshot.forEach((d) => {
                const dData = d.data()
                rawDocs.push(dData.data !== undefined ? dData.data : dData)
              })
              const cloudItems = extractEntitiesFromCloudRows(rawDocs)
              if (cloudItems.length > 0) {
                const localStr = localStorage.getItem('trufocus_crm_equipment_items_v1')
                let localItems: any[] = []
                if (localStr) {
                  try { localItems = JSON.parse(localStr) } catch (e) {}
                }
                const mergedMap = new Map<string, any>()
                cloudItems.forEach((item: any) => {
                  if (item && item.id) mergedMap.set(item.id, item)
                })
                if (Array.isArray(localItems)) {
                  localItems.forEach((item: any) => {
                    if (!item || !item.id) return
                    const cItem = mergedMap.get(item.id)
                    if (!cItem) {
                      mergedMap.set(item.id, item)
                    } else {
                      const lTime = new Date(item.updated_at || item.created_at || 0).getTime()
                      const cTime = new Date(cItem.updated_at || cItem.created_at || 0).getTime()
                      if (lTime > cTime) {
                        mergedMap.set(item.id, item)
                      }
                    }
                  })
                }
                const mergedList = Array.from(mergedMap.values())
                localStorage.setItem('trufocus_crm_equipment_items_v1', JSON.stringify(mergedList))
                window.dispatchEvent(new CustomEvent('trufocus_equipment_updated', { detail: mergedList }))
              }
            } catch (err) {
              console.warn('[CloudSync] Realtime local hydration error on equipment:', err)
            }
          }

          broadcastCloudSync(colName)
          activeRealtimeCallbacks.forEach((cb) => {
            try { cb() } catch (err) { console.error('Realtime sync callback error:', err) }
          })
        }, (err) => {
          console.warn(`[Firestore Realtime] Listener error on ${colName}:`, err)
        })
        unsubscribers.push(unsub)
      } catch (e) {
        console.warn(`[Firestore Realtime] Failed listener on ${colName}:`, e)
      }
    })
  }
}

function stopRealtimeListeners(): void {
  unsubscribers.forEach((u) => {
    try { u() } catch {}
  })
  unsubscribers = []
}

let realtimeAuthWatcherStarted = false

/**
 * Listeners need a Firebase login once the database is locked down, and the
 * login is restored asynchronously after page load. Start them on sign-in,
 * stop them on sign-out, instead of opening them immediately on every page
 * (including the login page and public pages, where they would be refused).
 */
function ensureRealtimeAuthWatcher(): void {
  if (realtimeAuthWatcherStarted) return
  realtimeAuthWatcherStarted = true
  onAuthStateChanged(auth, (user) => {
    if (user) {
      if (activeRealtimeCallbacks.size > 0) startRealtimeListeners()
    } else {
      stopRealtimeListeners()
    }
  })
}

/** Initialize Firestore Realtime Listener for multi-device sync */
export function initRealtimeCloudListener(onSyncCallback: () => void): () => void {
  activeRealtimeCallbacks.add(onSyncCallback)
  ensureRealtimeAuthWatcher()
  if (auth.currentUser) startRealtimeListeners()

  return () => {
    activeRealtimeCallbacks.delete(onSyncCallback)
    if (activeRealtimeCallbacks.size === 0) {
      stopRealtimeListeners()
    }
  }
}

let lastSyncedUid: string | null = null

/**
 * Run the startup cloud sync whenever a Firebase login becomes available
 * (including one restored on page load), never for signed-out visitors.
 * Returns an unsubscribe function.
 */
export function startCloudSyncWhenSignedIn(): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      lastSyncedUid = null
      return
    }
    if (lastSyncedUid === user.uid) return
    lastSyncedUid = user.uid
    initCloudDatabaseSync()
  })
}

/**
 * True only when a cloud read SUCCEEDED and the collection is genuinely empty.
 * pullTableFromCloud returns null when the read failed (offline, quota,
 * permission denied); that must never be treated as "empty", or this device
 * would overwrite the cloud with its own (possibly stale) copy.
 */
function isConfirmedEmpty(rows: any[] | null): boolean {
  return Array.isArray(rows) && rows.length === 0
}

/**
 * Merge cloud and local lists record-by-record (newest updated_at wins).
 * Records that exist only on this device are KEPT (and reported so they can
 * be uploaded) instead of being discarded by a wholesale cloud overwrite.
 */
function mergeRecordsById(cloudItems: any[], localItems: any[]): { merged: any[]; localOnlyOrNewer: number } {
  const keyOf = (r: any) => r?.id || r?.work_order_number || r?.enquiry_number || r?.receipt_number
  const timeOf = (r: any) => new Date(r?.updated_at || r?.created_at || 0).getTime()
  const map = new Map<string, any>()
  for (const c of cloudItems) {
    const k = keyOf(c)
    if (k) map.set(k, c)
  }
  let localOnlyOrNewer = 0
  for (const l of Array.isArray(localItems) ? localItems : []) {
    const k = keyOf(l)
    if (!k) continue
    const c = map.get(k)
    if (!c || timeOf(l) > timeOf(c)) {
      map.set(k, l)
      localOnlyOrNewer++
    }
  }
  return { merged: Array.from(map.values()), localOnlyOrNewer }
}

function readLocalList(key: string): any[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Hydrate all local stores from Firestore on application launch */
export async function initCloudDatabaseSync(): Promise<void> {
  try {
    // 1. Sync Business Profile
    const profileRows = await pullTableFromCloud('business_profile')
    const localProfileStr = localStorage.getItem('trufocus_crm_business_profile_v1')
    if (profileRows && profileRows.length > 0) {
      const latestProfile = profileRows[0]
      if (latestProfile && typeof latestProfile === 'object') {
        localStorage.setItem('trufocus_crm_business_profile_v1', JSON.stringify(latestProfile))
        broadcastCloudSync('business_profile', latestProfile)
      }
    } else if (isConfirmedEmpty(profileRows) && localProfileStr) {
      try {
        const localProfile = JSON.parse(localProfileStr)
        await pushEntityToCloud('business_profile', 'main', localProfile)
      } catch {}
    }

    // 2. Sync Work Orders
    const rawWoRows = await pullTableFromCloud('work_orders')
    const localWOsStr = localStorage.getItem('trufocus_crm_work_orders_v1')
    let localWOs: any[] = []
    if (localWOsStr) {
      try { localWOs = JSON.parse(localWOsStr) } catch (e) {}
    }
    localWOs = filterOutLegacyDemoItems(localWOs)

    if (rawWoRows && rawWoRows.length > 0) {
      const extractedCloud = extractEntitiesFromCloudRows(rawWoRows)
      const cloudWOs = filterOutLegacyDemoItems(extractedCloud)
      const mergedMap = new Map<string, any>()
      cloudWOs.forEach((w: any) => {
        const k = w.id || w.work_order_number
        if (k) mergedMap.set(k, w)
      })

      let hasLocalChanges = false
      if (Array.isArray(localWOs)) {
        localWOs.forEach((w: any) => {
          const key = w.id || w.work_order_number
          if (!key) return
          if (!mergedMap.has(key)) {
            mergedMap.set(key, w)
            hasLocalChanges = true
          } else {
            const cloudItem = mergedMap.get(key)
            const lTime = new Date(w.updated_at || w.archived_at || w.deleted_at || w.created_at || 0).getTime()
            const cTime = new Date(cloudItem.updated_at || cloudItem.archived_at || cloudItem.deleted_at || cloudItem.created_at || 0).getTime()

            const lArchived = Boolean(w.is_archived || w.status === 'archived')
            const cArchived = Boolean(cloudItem.is_archived || cloudItem.status === 'archived')
            const lDeleted = Boolean(w.deleted_at || w.status === 'deleted')
            const cDeleted = Boolean(cloudItem.deleted_at || cloudItem.status === 'deleted')

            if ((lArchived && !cArchived) || (lDeleted && !cDeleted)) {
              mergedMap.set(key, w)
              hasLocalChanges = true
            } else if (lTime > cTime) {
              mergedMap.set(key, w)
              hasLocalChanges = true
            }
          }
        })
      }

      const mergedList = Array.from(mergedMap.values())
      localStorage.setItem('trufocus_crm_work_orders_v1', JSON.stringify(mergedList))
      broadcastCloudSync('work_orders', mergedList)

      if (hasLocalChanges || cloudWOs.length !== extractedCloud.length) {
        await pushEntityToCloud('work_orders', 'main', mergedList)
      }
    } else if (isConfirmedEmpty(rawWoRows) && Array.isArray(localWOs) && localWOs.length > 0) {
      // Cloud is confirmed empty (not a failed read): seed it with local work orders
      await pushEntityToCloud('work_orders', 'main', localWOs)
    }

    // 3. Sync Enquiries
    const rawEnqRows = await pullTableFromCloud('enquiries')
    const localEnqsStr = localStorage.getItem('trufocus_crm_enquiries_v1')
    let localEnqs: any[] = []
    if (localEnqsStr) {
      try { localEnqs = JSON.parse(localEnqsStr) } catch (e) {}
    }

    if (rawEnqRows && rawEnqRows.length > 0) {
      const cloudEnqs = extractEntitiesFromCloudRows(rawEnqRows)
      if (cloudEnqs.length > 0) {
        const mergedMap = new Map<string, any>()
        cloudEnqs.forEach((e: any) => mergedMap.set(e.id || e.enquiry_number, e))
        let hasNewLocal = false
        if (Array.isArray(localEnqs)) {
          localEnqs.forEach((e: any) => {
            const key = e.id || e.enquiry_number
            if (key && !mergedMap.has(key)) {
              mergedMap.set(key, e)
              hasNewLocal = true
            }
          })
        }
        const mergedList = Array.from(mergedMap.values())
        localStorage.setItem('trufocus_crm_enquiries_v1', JSON.stringify(mergedList))
        broadcastCloudSync('enquiries', mergedList)

        if (hasNewLocal) {
          pushEntityToCloud('enquiries', 'main', mergedList)
        }
      }
    } else if (isConfirmedEmpty(rawEnqRows) && Array.isArray(localEnqs) && localEnqs.length > 0) {
      await pushEntityToCloud('enquiries', 'main', localEnqs)
    }

    // 4. Sync Team Members
    try {
      await fetchAllEmployeesFromCloud()
      broadcastCloudSync('team', null)
    } catch (e) {
      console.warn('[Cloud Sync] Failed to hydrate team members:', e)
    }

    // 5–7. Payments, post-production deliverables and customer portals.
    // These used to REPLACE the local copy with the cloud list, silently
    // discarding records that only existed on this device (e.g. a payment
    // whose save had failed). They are now merged record-by-record, and
    // local-only/newer records are uploaded.
    const listCollections: Array<{ table: string; localKeys: string[]; entity: string; dropDemo: boolean }> = [
      { table: 'finance_payments', localKeys: ['trufocus_crm_payments_v1'], entity: 'finance', dropDemo: true },
      { table: 'post_production', localKeys: ['trufocus_crm_post_production_v1'], entity: 'post_production', dropDemo: true },
      { table: 'customer_portals', localKeys: ['trufocus_crm_customer_portals_v1', 'trufocus_crm_portals_v1'], entity: 'customer_portals', dropDemo: false },
    ]
    for (const spec of listCollections) {
      const rows = await pullTableFromCloud(spec.table)
      if (rows === null) continue // read failed: leave both copies untouched
      // Use only the main list document. Per-record copies are never removed
      // when a record is deleted, so reading them would resurrect deletions.
      const mainList = rows.find((r: any) => Array.isArray(r))
      if (!mainList && rows.length > 0) continue // unexpected shape: don't touch anything
      const extracted: any[] = Array.isArray(mainList)
        ? (mainList.length > 0 && Array.isArray(mainList[0]) ? mainList.flat() : mainList).filter((r: any) => r && typeof r === 'object')
        : []
      const cloudItems = spec.dropDemo ? filterOutLegacyDemoItems(extracted) : extracted
      const localItems = spec.localKeys.map(readLocalList).find((l) => l.length > 0) || []
      const localClean = spec.dropDemo ? filterOutLegacyDemoItems(localItems) : localItems
      const { merged, localOnlyOrNewer } = mergeRecordsById(cloudItems, localClean)

      spec.localKeys.forEach((k) => localStorage.setItem(k, JSON.stringify(merged)))
      broadcastCloudSync(spec.entity, merged)
      if (merged.length > 0 && (localOnlyOrNewer > 0 || cloudItems.length !== extracted.length)) {
        await pushEntityToCloud(spec.table, 'main', merged)
      }
    }

    console.log('✅ Firebase Cloud Database Hydration completed successfully!')
  } catch (e) {
    console.warn('Notice: Firebase Cloud Database Hydration skipped:', e)
  }
}
