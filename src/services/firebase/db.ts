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
      // If data is wrapped in a payload/data envelope or direct record
      if (data && data.data !== undefined) {
        if (Array.isArray(data.data)) {
          items.push(...data.data)
        } else {
          items.push({ id: d.id, ...data.data })
        }
      } else {
        items.push({ id: d.id, ...data } as unknown as T)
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
