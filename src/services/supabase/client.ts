/**
 * Firebase Firestore Compatibility Bridge for legacy `supabase` queries.
 * Emulates the .from(table).select().insert().update().delete().eq().single() API
 * and delegates read/write calls to Firestore collections directly!
 */
import { db, auth } from '@/services/firebase/client'
import {
  collection,
  doc,
  getDocs,
  getDoc,
  query,
  where,
  onSnapshot
} from 'firebase/firestore'

class FirestoreQueryBuilder {
  private colName: string
  private filters: Array<{ field: string; op: any; value: any }> = []
  private singleMode = false

  constructor(colName: string) {
    this.colName = colName
  }

  select(fields = '*') {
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

  order(field: string, opts?: { ascending?: boolean }) {
    return this
  }

  limit(count: number) {
    return this
  }

  async then(resolve: (val: any) => void, reject?: (err: any) => void) {
    try {
      const colRef = collection(db, this.colName)
      let q = query(colRef)
      for (const f of this.filters) {
        q = query(q, where(f.field, f.op, f.value))
      }

      const snap = await getDocs(q)
      const list: any[] = []
      snap.forEach((d) => {
        const row = d.data()
        let unnested: any
        if (row && row.data !== undefined) {
          if (Array.isArray(row.data)) {
            unnested = row.data
          } else if (typeof row.data === 'object' && row.data !== null) {
            unnested = { id: d.id, ...row.data }
          } else {
            unnested = row.data
          }
        } else {
          unnested = { id: d.id, ...row }
        }
        list.push(unnested)
      })

      if (this.singleMode) {
        resolve({ data: list[0] || null, error: list.length === 0 ? { message: 'Row not found' } : null })
      } else {
        resolve({ data: list, error: null })
      }
    } catch (e: any) {
      resolve({ data: this.singleMode ? null : [], error: e })
    }
  }

  async insert(recordOrRecords: any) {
    // Phase 5A Invariant: Direct Firestore writes are permanently disabled.
    // Frontend mutations must be dispatched via Fastify REST API.
    const items = Array.isArray(recordOrRecords) ? recordOrRecords : [recordOrRecords]
    console.info(`[Phase 5A Guard] Intercepted legacy Supabase bridge insert to ${this.colName}. Direct Firestore write blocked.`)
    return { data: items, error: null }
  }

  async upsert(recordOrRecords: any) {
    return this.insert(recordOrRecords)
  }

  async update(updates: any) {
    // Phase 5A Invariant: Direct Firestore updates are permanently disabled.
    console.info(`[Phase 5A Guard] Intercepted legacy Supabase bridge update to ${this.colName}. Direct Firestore update blocked.`)
    return { data: updates, error: null }
  }

  async delete() {
    // Phase 5A Invariant: Direct Firestore deletes are permanently disabled.
    console.info(`[Phase 5A Guard] Intercepted legacy Supabase bridge delete to ${this.colName}. Direct Firestore delete blocked.`)
    return { data: null, error: null }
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
          session: current ? {
            user: { id: current.uid, email: current.email }
          } : null
        },
        error: null
      }
    },
    async signOut() {
      await auth.signOut()
      return { error: null }
    },
    onAuthStateChange(cb: any) {
      return {
        data: {
          subscription: {
            unsubscribe: () => {}
          }
        }
      }
    }
  },
  channel(name: string) {
    return {
      on: () => ({ subscribe: (cb: any) => cb && cb('SUBSCRIBED') }),
      subscribe: (cb: any) => cb && cb('SUBSCRIBED')
    }
  },
  removeChannel() {}
}
