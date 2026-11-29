/**
 * Firebase Firestore Compatibility Bridge for legacy `supabase` queries.
 * Emulates the .from(table).select().insert().update().delete().eq().single() API
 * and delegates read/write calls to Firestore collections with a hard timeout
 * and direct Firestore REST API fallback so WebChannel stalls never hang requests.
 */
import { db, auth, firebaseConfig } from '@/services/firebase/client'
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore'

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`
const SDK_TIMEOUT_MS = 1800

function sanitizeForFirestore(val: any): any {
  if (val === undefined) return null
  if (val === null || typeof val !== 'object') return val
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeForFirestore(item))
  }
  const clean: Record<string, any> = {}
  for (const [k, v] of Object.entries(val)) {
    if (v !== undefined) {
      clean[k] = sanitizeForFirestore(v)
    }
  }
  return clean
}

function toFirestoreRestValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null }
  if (typeof val === 'boolean') return { booleanValue: val }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) }
    return { doubleValue: val }
  }
  if (typeof val === 'string') return { stringValue: val }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreRestValue(item)),
      },
    }
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {}
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v)
      }
    }
    return { mapValue: { fields } }
  }
  return { stringValue: String(val) }
}

function fromFirestoreRestValue(fsVal: any): any {
  if (!fsVal || typeof fsVal !== 'object') return null
  if ('nullValue' in fsVal) return null
  if ('booleanValue' in fsVal) return Boolean(fsVal.booleanValue)
  if ('integerValue' in fsVal) return Number(fsVal.integerValue)
  if ('doubleValue' in fsVal) return Number(fsVal.doubleValue)
  if ('timestampValue' in fsVal) return String(fsVal.timestampValue)
  if ('stringValue' in fsVal) return String(fsVal.stringValue)
  if ('arrayValue' in fsVal) {
    const values = fsVal.arrayValue?.values
    return Array.isArray(values) ? values.map(fromFirestoreRestValue) : []
  }
  if ('mapValue' in fsVal) {
    const fields = fsVal.mapValue?.fields || {}
    const out: Record<string, any> = {}
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreRestValue(v)
    }
    return out
  }
  return null
}

function fromFirestoreRestDoc(docJson: any): { id?: string; data: any } | null {
  if (!docJson || !docJson.fields) return null
  const docId = typeof docJson.name === 'string' ? docJson.name.split('/').pop() : undefined
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = fromFirestoreRestValue(v)
  }
  return { id: docId, data: out }
}

/** A cloud read that failed (as opposed to one that returned no rows). */
export class FirestoreReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FirestoreReadError'
  }
}

/** Firebase login token for direct REST calls (required once security rules are on). */
async function restAuthHeaders(): Promise<Record<string, string>> {
  try {
    const token = await auth.currentUser?.getIdToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

/**
 * Lists a collection via REST. THROWS when the read fails (refused, offline,
 * timeout) instead of returning [], so callers never mistake a failed read
 * for an empty collection and overwrite real data.
 */
export async function restListCollection(colName: string): Promise<any[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/${encodeURIComponent(colName)}?pageSize=300`,
      { method: 'GET', signal: controller.signal, headers: await restAuthHeaders() }
    )
    if (!res.ok) throw new FirestoreReadError(`REST read of '${colName}' failed with HTTP ${res.status}`)
    const json = await res.json()
    // A successful read of an empty collection has no `documents` field.
    if (!Array.isArray(json?.documents)) return []
    const list: any[] = []
    for (const rawDoc of json.documents) {
      const parsed = fromFirestoreRestDoc(rawDoc)
      if (!parsed) continue
      list.push(unwrapRecordEnvelope(parsed.data, parsed.id))
    }
    return list
  } finally {
    clearTimeout(timer)
  }
}

export async function restWriteDocument(
  colName: string,
  docId: string,
  cleanPayload: any
): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const nowIso = new Date().toISOString()
    const fsBody = {
      fields: {
        id: toFirestoreRestValue(docId),
        data: toFirestoreRestValue(sanitizeForFirestore(cleanPayload)),
        updated_at: toFirestoreRestValue(nowIso),
      },
    }
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(await restAuthHeaders()) },
        body: JSON.stringify(fsBody),
        signal: controller.signal,
      }
    )
    clearTimeout(timer)
    return res.ok
  } catch {
    return false
  }
}

export async function restDeleteDocument(colName: string, docId: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}`,
      { method: 'DELETE', signal: controller.signal, headers: await restAuthHeaders() }
    )
    clearTimeout(timer)
    return res.ok || res.status === 404
  } catch {
    return false
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('FIRESTORE_SDK_TIMEOUT')), ms)
    promise
      .then((val) => {
        clearTimeout(timer)
        resolve(val)
      })
      .catch((err) => {
        clearTimeout(timer)
        reject(err)
      })
  })
}

function unwrapRecordEnvelope(raw: any, docId?: string): any {
  if (!raw || typeof raw !== 'object') return raw
  let current = raw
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
      return current.data
    }
    if (typeof current.data === 'object') {
      current = { id: docId || current.id, ...current.data }
      guard++
    } else {
      return current.data
    }
  }
  if (docId && current && typeof current === 'object' && !Array.isArray(current) && !current.id) {
    return { id: docId, ...current }
  }
  return current
}

function matchesFilters(item: any, filters: Array<{ field: string; op: any; value: any }>): boolean {
  if (!filters.length) return true
  for (const f of filters) {
    const actual = item?.[f.field]
    if (f.op === '==') {
      if (actual !== f.value) return false
    } else if (f.op === '!=') {
      if (actual === f.value) return false
    } else if (f.op === 'in') {
      if (!Array.isArray(f.value) || !f.value.includes(actual)) return false
    }
  }
  return true
}

class FirestoreQueryBuilder {
  private colName: string
  private filters: Array<{ field: string; op: any; value: any }> = []
  private singleMode = false

  constructor(colName: string) {
    this.colName = colName
  }

  select(_fields = '*') {
    return this
  }

  eq(field: string, value: any) {
    this.filters.push({ field, op: '==', value })
    return this
  }

  neq(field: string, value: any) {
    this.filters.push({ field, op: '!=', value })
    return this
  }

  in(field: string, values: any[]) {
    this.filters.push({ field, op: 'in', value: values })
    return this
  }

  single() {
    this.singleMode = true
    return this
  }

  maybeSingle() {
    this.singleMode = true
    return this
  }

  order(_field: string, _opts?: { ascending?: boolean }) {
    return this
  }

  limit(_count: number) {
    return this
  }

  private async fetchMatchingRows(): Promise<any[]> {
    try {
      const colRef = collection(db, this.colName)
      let q = query(colRef)
      for (const f of this.filters) {
        q = query(q, where(f.field, f.op, f.value))
      }
      const snap = await withTimeout(getDocs(q), SDK_TIMEOUT_MS)
      const list: any[] = []
      snap.forEach((d) => {
        const row = d.data()
        const unnested = unwrapRecordEnvelope(row, d.id)
        list.push(unnested)
      })
      return list
    } catch {
      const allRows = await restListCollection(this.colName)
      return allRows.filter((row) => matchesFilters(row, this.filters))
    }
  }

  async then(resolve: (val: any) => void, _reject?: (err: any) => void) {
    try {
      const list = await this.fetchMatchingRows()
      if (this.singleMode) {
        resolve({
          data: list[0] || null,
          error: list.length === 0 ? { message: 'Row not found' } : null,
        })
      } else {
        resolve({ data: list, error: null })
      }
    } catch (e: any) {
      resolve({ data: this.singleMode ? null : [], error: e })
    }
  }

  async insert(recordOrRecords: any) {
    try {
      const items = Array.isArray(recordOrRecords) ? recordOrRecords : [recordOrRecords]
      for (const item of items) {
        const id = item.id || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        const cleanPayload = sanitizeForFirestore(unwrapRecordEnvelope(item, id))
        const envelope = {
          id,
          data: cleanPayload,
          updated_at: new Date().toISOString(),
        }
        try {
          await withTimeout(
            setDoc(doc(db, this.colName, id), envelope, { merge: true }),
            SDK_TIMEOUT_MS
          )
        } catch {
          const ok = await restWriteDocument(this.colName, id, cleanPayload)
          if (!ok) {
            throw new Error(`Failed to persist document ${this.colName}/${id}`)
          }
        }
      }
      return { data: items, error: null }
    } catch (e: any) {
      return { data: null, error: e }
    }
  }

  async upsert(recordOrRecords: any) {
    return this.insert(recordOrRecords)
  }

  async update(updates: any) {
    try {
      const matchingRows = await this.fetchMatchingRows()
      for (const existing of matchingRows) {
        const docId = existing?.id
        if (!docId) continue
        const nextData = sanitizeForFirestore(
          existing && typeof existing === 'object' && !Array.isArray(existing)
            ? { ...existing, ...unwrapRecordEnvelope(updates), updated_at: new Date().toISOString() }
            : unwrapRecordEnvelope(updates, docId)
        )
        try {
          await withTimeout(
            setDoc(
              doc(db, this.colName, docId),
              { id: docId, data: nextData, updated_at: new Date().toISOString() },
              { merge: true }
            ),
            SDK_TIMEOUT_MS
          )
        } catch {
          await restWriteDocument(this.colName, docId, nextData)
        }
      }
      return { data: updates, error: null }
    } catch (e: any) {
      return { data: null, error: e }
    }
  }

  async delete() {
    try {
      const matchingRows = await this.fetchMatchingRows()
      for (const existing of matchingRows) {
        const docId = existing?.id
        if (!docId) continue
        try {
          await withTimeout(deleteDoc(doc(db, this.colName, docId)), SDK_TIMEOUT_MS)
        } catch {
          await restDeleteDocument(this.colName, docId)
        }
      }
      return { data: null, error: null }
    } catch (e: any) {
      return { data: null, error: e }
    }
  }
}

export const supabase: any = {
  from(tableName: string) {
    return new FirestoreQueryBuilder(tableName)
  },
  auth: {
    async getSession() {
      const current = auth.currentUser
      return {
        data: {
          session: current
            ? {
                user: { id: current.uid, email: current.email },
              }
            : null,
        },
        error: null,
      }
    },
    async signUp() {
      return { data: { user: null }, error: null }
    },
    async resetPasswordForEmail() {
      return { data: null, error: null }
    },
    async signOut() {
      await auth.signOut()
      return { error: null }
    },
    onAuthStateChange(_cb: any) {
      return {
        data: {
          subscription: {
            unsubscribe: () => {},
          },
        },
      }
    },
  },
  channel(_name: string) {
    return {
      on: () => ({ subscribe: (cb: any) => cb && cb('SUBSCRIBED') }),
      subscribe: (cb: any) => cb && cb('SUBSCRIBED'),
    }
  },
  removeChannel() {},
}
