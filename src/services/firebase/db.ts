import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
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
  try {
    const docRef = doc(db, collectionName, id)
    await setDoc(docRef, {
      id,
      data,
      updated_at: new Date().toISOString()
    }, { merge: true })
    return true
  } catch (error) {
    console.warn(`[Firestore] Error saving document to ${collectionName}/${id}:`, error)
    return false
  }
}

export async function removeDocument(collectionName: string, id: string): Promise<boolean> {
  try {
    const docRef = doc(db, collectionName, id)
    await deleteDoc(docRef)
    return true
  } catch (error) {
    console.warn(`[Firestore] Error removing document ${collectionName}/${id}:`, error)
    return false
  }
}
