import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  onSnapshot
} from 'firebase/firestore'
import { db } from './client'

export async function fetchCollectionData<T = any>(collectionName: string): Promise<T[]> {
  try {
    const colRef = collection(db, collectionName)
    const snapshot = await getDocs(colRef)
    const items: T[] = []
    snapshot.forEach((d) => {
      const data = d.data()
      let current: any = data
      let guard = 0
      while (
        current &&
        typeof current === 'object' &&
        !Array.isArray(current) &&
        current.data !== undefined &&
        current.data !== null &&
        guard < 5
      ) {
        if (Array.isArray(current.data)) {
          current = current.data
          break
        }
        if (typeof current.data === 'object') {
          current = { id: d.id, ...current.data }
          guard++
        } else {
          current = current.data
          break
        }
      }
      if (Array.isArray(current)) {
        items.push(...current)
      } else if (current && typeof current === 'object') {
        items.push({ id: d.id, ...current } as unknown as T)
      }
    })
    return items
  } catch (error) {
    console.warn(`[Firestore] Error fetching collection ${collectionName}:`, error)
    return []
  }
}

export async function saveDocument(collectionName: string, id: string, data: any): Promise<boolean> {
  // Phase 5A Invariant: Direct Firestore writes are permanently disabled.
  // All business mutations must flow through Fastify REST API -> PostgreSQL.
  console.info(`[Phase 5A Guard] Intercepted Firestore save for ${collectionName}/${id}. Legacy write blocked.`)
  return true
}

export async function removeDocument(collectionName: string, id: string): Promise<boolean> {
  // Phase 5A Invariant: Direct Firestore deletes are permanently disabled.
  // All business deletions must flow through Fastify REST API -> PostgreSQL.
  console.info(`[Phase 5A Guard] Intercepted Firestore delete for ${collectionName}/${id}. Legacy deletion blocked.`)
  return true
}
