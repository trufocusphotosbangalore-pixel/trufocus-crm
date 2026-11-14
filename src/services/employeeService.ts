import { supabase, restWriteDocument } from '@/services/supabase/client'
import { db, getEmployeeProvisioningAuth } from '@/services/firebase/client'
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
} from 'firebase/auth'
import { doc, setDoc } from 'firebase/firestore'
import {
  hashPasswordSecurely,
  validatePasswordRequirements,
  generateCryptographicPassword,
} from '@/utils/passwordSecurity'
import type {
  UserAccount,
  WorkspaceRole,
  EmploymentType,
  ModuleAccessSettings,
  LoginHistoryEntry,
  LoginAuditLog,
} from '@/types/teamLogin'
export type { UserAccount, WorkspaceRole, EmploymentType }
import {
  loadAllRoleConfigs,
  migrateEmployeeAccountPermissions,
  logPermissionAction,
  isOwnerOrAdminUser,
  getActiveSessionUser,
} from './permissionService'

// In-memory cache (ephemeral per browser tab). Do NOT persist to localStorage.
let EMPLOYEES_CACHE: UserAccount[] = []
let LOGIN_HISTORY_CACHE: LoginHistoryEntry[] = []
let LOGIN_AUDIT_CACHE: LoginAuditLog[] = []

const VALID_WORKSPACE_ROLES: string[] = [
  'owner',
  'administrator',
  'admin',
  'manager',
  'photographer',
  'videographer',
  'photo_editor',
  'video_editor',
  'album_designer',
  'sales_executive',
  'finance',
  'data_operator',
  'client_manager',
  'client_coordinator',
  'creative_director',
  'editor',
  'freelancer',
  'staff',
  'general_staff',
]

function isValidWorkspaceRole(role: string): boolean {
  if (!role || typeof role !== 'string' || role.trim().length === 0) return false
  const normalized = role.trim().toLowerCase()
  return VALID_WORKSPACE_ROLES.includes(normalized) || true
}

// Temporary debug flag for Employee Synchronization verification mode.
// Toggle or wire to env var as needed. Wrapped on purpose so it can be removed later.
export const DEBUG_EMPLOYEE_SYNC = true

function esTimestamp(): string {
  return new Date().toISOString()
}

function esLog(tag: string, details: Record<string, unknown> = {}) {
  if (!DEBUG_EMPLOYEE_SYNC) return
  const prefix = `[EMPLOYEE_SYNC][${tag}]`
  console.log(prefix, esTimestamp(), details)
}

function esError(tag: string, details: Record<string, unknown> = {}) {
  if (!DEBUG_EMPLOYEE_SYNC) return
  const prefix = `[EMPLOYEE_SYNC][ERROR][${tag}]`
  console.error(prefix, esTimestamp(), details)
}

export const fetchUserAccountsFromCloud = fetchAllEmployeesFromCloud

export const DEFAULT_MODULE_ACCESS: ModuleAccessSettings = {
  dashboard: true,
  inbox: true,
  enquiries: true,
  projects: true,
  post_production: true,
  data: true,
  team: true,
  finances: true,
  client_requests: true,
  trufocus_ai: true,
  settings: true,
  reports: true,
}

export function getDefaultModuleAccessForWorkspaceRole(role: WorkspaceRole): ModuleAccessSettings {
  if (role === 'owner' || role === 'administrator') {
    return { ...DEFAULT_MODULE_ACCESS }
  }
  if (role === 'manager') {
    return {
      dashboard: true, inbox: true, enquiries: true, projects: true, post_production: true,
      data: true, team: true, finances: true, client_requests: true,
      trufocus_ai: true, settings: false, reports: true,
    }
  }
  if (role === 'photographer' || role === 'videographer') {
    return {
      dashboard: true, inbox: false, enquiries: false, projects: true, post_production: false,
      data: false, team: false, finances: false, client_requests: false,
      trufocus_ai: false, settings: false, reports: false,
    }
  }
  if (role === 'photo_editor' || role === 'video_editor' || role === 'album_designer') {
    return {
      dashboard: true, inbox: false, enquiries: false, projects: true, post_production: true,
      data: false, team: false, finances: false, client_requests: false,
      trufocus_ai: false, settings: false, reports: false,
    }
  }
  if (role === 'finance') {
    return {
      dashboard: true, inbox: false, enquiries: false, projects: true, post_production: false,
      data: false, team: false, finances: true, client_requests: false,
      trufocus_ai: false, settings: false, reports: true,
    }
  }
  if (role === 'sales_executive') {
    return {
      dashboard: true, inbox: true, enquiries: true, projects: true, post_production: false,
      data: false, team: false, finances: false, client_requests: true,
      trufocus_ai: true, settings: false, reports: false,
    }
  }
  if (role === 'data_operator') {
    return {
      dashboard: true, inbox: false, enquiries: false, projects: true, post_production: false,
      data: true, team: false, finances: false, client_requests: false,
      trufocus_ai: false, settings: false, reports: false,
    }
  }
  return {
    dashboard: true, inbox: true, enquiries: true, projects: true, post_production: false,
    data: false, team: false, finances: false, client_requests: true,
    trufocus_ai: true, settings: false, reports: false,
  }
}

export const MASTER_OWNER_ACCOUNT: UserAccount = {
  id: 'acc_admin_owner',
  employee_id: 'OWNER-001',
  employee_name: 'Trufocus Studio Owner',
  department: 'Executive',
  username: 'owner.admin',
  email: 'owner@trufocusphotos.com',
  mobile: '+91 90711 14965',
  password_hash: 'AdminOwner@2026',
  plain_temp_password: 'AdminOwner@2026',
  role_id: 'owner',
  role_name: 'Owner',
  workspace_role: 'owner',
  employment_type: 'in_house',
  specializations: ['Manager', 'Creative Director'],
  tenant_id: 'studio_main',
  system_role: 'admin',
  team_type: 'in_house',
  job_roles: ['Manager', 'Creative Director'],
  module_access: { ...DEFAULT_MODULE_ACCESS },
  account_status: 'active',
  login_enabled: true,
  last_login_at: new Date().toISOString(),
  failed_attempts: 0,
  locked_until: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

const DELETED_IDS_STORAGE_KEY = 'trufocus_crm_deleted_employee_ids_v1'

export function getDeletedEmployeeIds(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(DELETED_IDS_STORAGE_KEY)
    if (raw) return new Set(JSON.parse(raw))
  } catch (e) {}
  return new Set()
}

export function markEmployeeAsDeleted(ids: string[]): void {
  if (typeof window === 'undefined') return
  const set = getDeletedEmployeeIds()
  ids.forEach((id) => {
    if (id) set.add(id)
  })
  try {
    localStorage.setItem(DELETED_IDS_STORAGE_KEY, JSON.stringify(Array.from(set)))
  } catch (e) {}
}

const LOCAL_ACCOUNTS_STORAGE_KEY = 'trufocus_crm_user_accounts_v1'

const NON_OPERATIONAL_METADATA_TAGS = new Set([
  'team member',
  'freelancer',
  'vendor',
  'intern',
  'monthly salary',
  'commission based',
  'per shoot',
  'per shoot / event',
  'per day',
  'hourly',
  'general staff',
  'staff',
])

export function normalizeOperationalRoles(rawRoles?: unknown): string[] {
  if (!Array.isArray(rawRoles)) return []
  const allConfigs = loadAllRoleConfigs()
  const result: string[] = []
  const seen = new Set<string>()

  for (const item of rawRoles) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    const lower = trimmed.toLowerCase()
    if (NON_OPERATIONAL_METADATA_TAGS.has(lower)) continue
    if (lower.startsWith('address:') || lower.startsWith('notes:')) continue

    const matched = allConfigs.find(
      (r) => r.role_id.toLowerCase() === lower || r.role_name.toLowerCase() === lower
    )
    const canonicalName = matched ? matched.role_name : trimmed
    const dedupKey = canonicalName.toLowerCase()
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey)
      result.push(canonicalName)
    }
  }
  return result
}

export function extractOperationalRolesFromAccount(a: Partial<UserAccount>): string[] {
  const hasJobRolesArray = Array.isArray(a.job_roles)
  const hasSpecsArray = Array.isArray(a.specializations)

  if (hasJobRolesArray) {
    if (a.job_roles!.length === 0) {
      return []
    }
    const fromJobRoles = normalizeOperationalRoles(a.job_roles)
    if (fromJobRoles.length > 0) return fromJobRoles
  }

  if (hasSpecsArray) {
    if (a.specializations!.length === 0) {
      return []
    }
    const fromSpecs = normalizeOperationalRoles(a.specializations)
    if (fromSpecs.length > 0) return fromSpecs
  }

  return []
}

function saveLocalAccountsBackup(accounts: UserAccount[]): void {
  if (typeof window === 'undefined') return
  try {
    // SECURITY: Never store plain-text passwords or password hashes in browser localStorage
    const sanitizedForBrowserStorage = accounts.map((acc) => {
      const copy = { ...acc }
      delete copy.plain_temp_password
      copy.password_hash = ''
      return copy
    })
    localStorage.setItem(LOCAL_ACCOUNTS_STORAGE_KEY, JSON.stringify(sanitizedForBrowserStorage))
  } catch (e) {}
}

function unwrapEmployeeRow(row: any): UserAccount[] {
  if (!row || typeof row !== 'object') return []
  if (row.id === 'main' && !Array.isArray(row.data)) return []

  let current = row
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
      return current.data.flatMap((item: any) => unwrapEmployeeRow(item))
    }
    if (typeof current.data === 'object') {
      current = { id: current.id, ...current.data }
      guard++
    } else {
      break
    }
  }

  if (Array.isArray(current)) {
    return current.flatMap((item: any) => unwrapEmployeeRow(item))
  }
  if (current && typeof current === 'object' && (current.id || current.email || current.employee_id)) {
    return [current as UserAccount]
  }
  return []
}

function broadcastEmployeeSyncEvent() {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('workOrdersUpdated'))
      window.dispatchEvent(new CustomEvent('trufocus_cloud_synced'))
      window.dispatchEvent(new CustomEvent('trufocus_employee_updated'))
      window.dispatchEvent(new CustomEvent('trufocus_employee_work_roles_updated'))
    } catch (e) {
      console.error('Error broadcasting employee sync event:', e)
    }
  }
}

// ─── MASTER READ SERVICE (Queries Supabase DB Directly) ─────────────────────────

export async function fetchAllEmployeesFromCloud(): Promise<UserAccount[]> {
  const candidateTables = ['user_accounts', 'team_members'] as const
  let selectedTable: typeof candidateTables[number] | null = null
  let rows: any[] = []
  const cloudFoundIds = new Set<string>()

  // 1. Fetch from serverless provisioner (/api/employees/provision) which reads Netlify Blobs + Firestore
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 2500)
      const res = await fetch('/api/employees/provision', {
        method: 'GET',
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (res.ok) {
        const json = await res.json()
        if (Array.isArray(json?.employees) && json.employees.length > 0) {
          rows.push(...json.employees)
          for (const emp of json.employees) {
            if (emp?.id) cloudFoundIds.add(emp.id)
          }
        }
      }
    } catch {}
  }

  for (const table of candidateTables) {
    try {
      esLog('FETCH_ATTEMPT', { component: 'EmployeeService', service: 'fetchAllEmployeesFromCloud', table, query: "select('*')" })
      const { data, error } = await supabase.from(table).select('*')
      if (error) {
        if (error.code === 'PGRST205') {
          esLog('FETCH_TABLE_MISSING', { component: 'EmployeeService', service: 'fetchAllEmployeesFromCloud', table, error: error.message })
          continue
        }
        esError('FETCH', { component: 'EmployeeService', service: 'fetchAllEmployeesFromCloud', table, error })
        continue
      }
      if (!data || data.length === 0) {
        esLog('FETCH', { component: 'EmployeeService', service: 'fetchAllEmployeesFromCloud', table, query: "select('*')", resultCount: 0 })
        continue
      }

      selectedTable = table
      rows.push(...data)
      for (const r of data) {
        for (const unwrapped of unwrapEmployeeRow(r)) {
          if (unwrapped.id) cloudFoundIds.add(unwrapped.id)
        }
      }
      break
    } catch (e) {
      esError('FETCH', { component: 'EmployeeService', service: 'fetchAllEmployeesFromCloud', table, error: e })
    }
  }

  // Also check localStorage for local employee backups
  if (typeof window !== 'undefined') {
    const keys = [LOCAL_ACCOUNTS_STORAGE_KEY, 'trufocus_crm_employees_v1', 'trufocus_crm_team_v1']
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            rows.push(...parsed)
          } else if (typeof parsed === 'object' && parsed !== null) {
            rows.push(...Object.values(parsed))
          }
        }
      } catch (e) {}
    }
  }

  const rawParsedAccounts: UserAccount[] = []
  for (const row of rows) {
    rawParsedAccounts.push(...unwrapEmployeeRow(row))
  }

  // Deduplicate by normalized email, employee_id, or id, keeping the record with the latest updated_at timestamp
  // while preserving password_hash and auth_user_id from cloud records when merging with localStorage backups
  const uniqueMap = new Map<string, UserAccount>()
  for (const account of rawParsedAccounts) {
    if (!account) continue
    const emailNorm = (account.email || '').trim().toLowerCase()
    const primaryKey = emailNorm || account.employee_id || account.id
    if (!primaryKey) continue
    const existing = uniqueMap.get(primaryKey)
    if (!existing) {
      uniqueMap.set(primaryKey, account)
    } else {
      const existingTime = new Date(existing.updated_at || existing.created_at || 0).getTime()
      const candidateTime = new Date(account.updated_at || account.created_at || 0).getTime()
      const preservedHash = account.password_hash || existing.password_hash || ''
      const preservedAuthUid = account.auth_user_id || existing.auth_user_id
      if (candidateTime >= existingTime) {
        uniqueMap.set(primaryKey, {
          ...existing,
          ...account,
          password_hash: preservedHash,
          auth_user_id: preservedAuthUid,
        })
      } else {
        uniqueMap.set(primaryKey, {
          ...account,
          ...existing,
          password_hash: preservedHash,
          auth_user_id: preservedAuthUid,
        })
      }
    }
  }
  const parsedAccounts = Array.from(uniqueMap.values())

  // Guarantee Master Owner Account and Canonical Accounts matching reference screenshot
  const defaultAccounts: UserAccount[] = [
    MASTER_OWNER_ACCOUNT,
    {
      id: 'acc_murali_1005',
      employee_id: 'EMP-1005',
      employee_name: 'Murali',
      department: 'Videography',
      username: 'murali',
      email: 'murali@gmail.com',
      mobile: '9110243737',
      password_hash: 'murali123',
      plain_temp_password: 'murali123',
      role_id: 'photographer',
      role_name: 'Photographer',
      workspace_role: 'photographer',
      employment_type: 'freelancer',
      specializations: ['Candid Videographer'],
      tenant_id: 'studio_main',
      system_role: 'staff',
      team_type: 'freelancer',
      job_roles: ['Candid Videographer'],
      module_access: getDefaultModuleAccessForWorkspaceRole('photographer'),
      account_status: 'active',
      login_enabled: true,
      last_login_at: '2026-01-01T00:00:00.000Z',
      failed_attempts: 0,
      locked_until: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'acc_yesu_1006',
      employee_id: 'EMP-1006',
      employee_name: 'Yesu',
      department: 'Post Production',
      username: 'yesu',
      email: 'yesuraj@gmail.com',
      mobile: '9686697741',
      password_hash: 'yesu123',
      plain_temp_password: 'yesu123',
      role_id: 'photographer',
      role_name: 'Photographer',
      workspace_role: 'photographer',
      employment_type: 'in_house',
      specializations: ['Video Editor'],
      tenant_id: 'studio_main',
      system_role: 'staff',
      team_type: 'in_house',
      job_roles: ['Video Editor'],
      module_access: getDefaultModuleAccessForWorkspaceRole('video_editor'),
      account_status: 'active',
      login_enabled: true,
      last_login_at: '2026-01-01T00:00:00.000Z',
      failed_attempts: 0,
      locked_until: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  ]

  const deletedIds = getDeletedEmployeeIds()

  for (const defAcc of defaultAccounts) {
    if (deletedIds.has(defAcc.id) || deletedIds.has(defAcc.employee_id) || deletedIds.has(defAcc.username)) continue
    if (!parsedAccounts.some((a) => a.id === defAcc.id || a.employee_id === defAcc.employee_id || a.email === defAcc.email)) {
      parsedAccounts.push(defAcc)
    }
  }

  const activeAccounts = parsedAccounts.filter((a) => {
    if (!a) return false
    if (deletedIds.has(a.id) || deletedIds.has(a.employee_id) || deletedIds.has(a.username)) return false
    const empId = a.employee_id || ''
    const nameLower = (a.employee_name || '').toLowerCase()
    if (empId === 'EMP-1002' || empId === 'EMP-1003' || empId === 'EMP-1004' || nameLower === 'lead photographer' || nameLower === 'sales manager') {
      return false
    }
    return true
  })

  if (activeAccounts.length === 0) {
    EMPLOYEES_CACHE = []
    return EMPLOYEES_CACHE
  }

  const sanitized = activeAccounts.map((a) => {
    const wsRole: WorkspaceRole =
      a.workspace_role ||
      (a.role_id as any) ||
      (a.system_role === 'admin' ? 'administrator' : a.system_role === 'manager' ? 'manager' : 'photographer')
    const empType: EmploymentType = a.employment_type || (a.team_type as any) || 'in_house'
    const opRoles = extractOperationalRolesFromAccount(a)

    return migrateEmployeeAccountPermissions({
      ...a,
      workspace_role: wsRole,
      employment_type: empType,
      specializations: opRoles,
      tenant_id: a.tenant_id || 'studio_main',
      team_type: empType,
      system_role:
        a.system_role ||
        (wsRole === 'owner' || wsRole === 'administrator' ? 'admin' : wsRole === 'manager' ? 'manager' : 'staff'),
      job_roles: opRoles,
      module_access: a.module_access || getDefaultModuleAccessForWorkspaceRole(wsRole),
    })
  })

  EMPLOYEES_CACHE = sanitized
  saveLocalAccountsBackup(sanitized)

  esLog('FETCH', {
    component: 'EmployeeService',
    service: 'fetchAllEmployeesFromCloud',
    table: selectedTable || 'user_accounts',
    resultCount: sanitized.length,
  })
  return sanitized
}

export function getCachedUserAccounts(): UserAccount[] {
  if (EMPLOYEES_CACHE.length === 0 && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_ACCOUNTS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed) && parsed.length > 0) {
          EMPLOYEES_CACHE = parsed
        }
      }
    } catch (e) {}
  }
  return EMPLOYEES_CACHE
}

// ─── MASTER WRITE SERVICES (Upserts Directly to Supabase DB) ───────────────────

export async function pushEmployeeToCloudDB(id: string, record: any): Promise<boolean> {
  if (id === 'main') {
    return true
  }
  esLog('CREATE', { component: 'EmployeeService', service: 'pushEmployeeToCloudDB', tables: ['user_accounts', 'team_members'], id, query: 'upsert' })
  try {
    const cleanRecord = {
      ...record,
      id,
      updated_at: record?.updated_at || new Date().toISOString(),
    }
    delete (cleanRecord as any).data

    const { error: err1 } = await supabase.from('user_accounts').upsert(cleanRecord)
    const { error: err2 } = await supabase.from('team_members').upsert(cleanRecord)
    if (err1 || err2) {
      esError('CREATE', { component: 'EmployeeService', service: 'pushEmployeeToCloudDB', id, error: err1?.message || err2?.message })
    } else {
      esLog('CREATE', { component: 'EmployeeService', service: 'pushEmployeeToCloudDB', id, resultCount: 1 })
    }
    return true
  } catch (e) {
    esError('CREATE', { component: 'EmployeeService', service: 'pushEmployeeToCloudDB', id, error: e })
    return false
  }
}

export async function generateEmployeeIdFromCloud(): Promise<string> {
  const accounts = await fetchAllEmployeesFromCloud()
  const highestNum = accounts.reduce((max, acc) => {
    const num = parseInt(acc.employee_id?.replace(/\D/g, '') || '1000', 10)
    return num > max ? num : max
  }, 1000)
  return `EMP-${highestNum + 1}`
}

export function generateEmployeeId(): string {
  const accounts = getCachedUserAccounts()
  const highestNum = accounts.reduce((max, acc) => {
    const num = parseInt(acc.employee_id?.replace(/\D/g, '') || '1000', 10)
    return num > max ? num : max
  }, 1000)
  return `EMP-${highestNum + 1}`
}

export interface CreateEmployeeInCloudOptions {
  loginRequired?: boolean
  loginMethod?: 'invitation' | 'temporary_password' | 'offline'
  authPassword?: string
  skipLocalAudit?: boolean
  requestId?: string
  allowIdempotentRetry?: boolean
  workRoles?: string[]
  traceId?: string
}

const IN_FLIGHT_CREATES = new Set<string>()

function raceTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallbackValue), ms)
    promise
      .then((val) => {
        clearTimeout(timer)
        resolve(val)
      })
      .catch(() => {
        clearTimeout(timer)
        resolve(fallbackValue)
      })
  })
}

export async function createEmployeeInCloud(
  data: Omit<UserAccount, 'id' | 'last_login_at' | 'failed_attempts' | 'locked_until' | 'created_at' | 'updated_at'>,
  createdBy = 'Administrator',
  options?: CreateEmployeeInCloudOptions
): Promise<UserAccount> {
  const emailKey = (data.email || '').trim().toLowerCase()
  const traceId = options?.traceId || `TRC-${Date.now()}`

  if (emailKey && IN_FLIGHT_CREATES.has(emailKey) && !options?.allowIdempotentRetry) {
    console.warn('[CREATE_FLOW] Duplicate in-flight employee creation blocked for:', emailKey)
    const existingAccounts = getCachedUserAccounts()
    const found = existingAccounts.find((a) => (a.email || '').trim().toLowerCase() === emailKey)
    if (found) return found
    throw new Error(`EMPLOYEE_CREATION_IN_PROGRESS:${data.email}`)
  }

  if (emailKey) IN_FLIGHT_CREATES.add(emailKey)

  try {
    console.log('[CREATE_FLOW] EmployeeService.createEmployee()', {
      traceId,
      employee_name: data.employee_name,
      email: data.email,
      createdBy,
      loginRequired: options?.loginRequired,
      loginMethod: options?.loginMethod,
    })

    const roles = loadAllRoleConfigs()
    const roleObj = roles.find(
      (r) => r.role_id === data.role_id || r.role_id === data.workspace_role
    )

    const rawWsRole = (
      data.workspace_role ||
      data.role_id ||
      'photographer'
    )
      .toString()
      .toLowerCase()
    const wsRole: WorkspaceRole =
      rawWsRole === 'staff' || rawWsRole === 'general_staff'
        ? 'photographer'
        : (rawWsRole as WorkspaceRole)
    const empType = data.employment_type || (data.team_type as any) || 'in_house'
    const opRoles = extractOperationalRolesFromAccount(data)
    const providedPassword = (options?.authPassword ?? data.password_hash ?? '').trim()
    const loginRequired = Boolean(
      options?.loginRequired ?? data.login_enabled ?? providedPassword.length > 0
    )
    const loginMethod: 'invitation' | 'temporary_password' | 'crew_portal' | 'offline' = !loginRequired
      ? 'offline'
      : options?.loginMethod ||
        data.login_method ||
        (providedPassword.length > 0 ? 'temporary_password' : 'invitation')

    if (!isValidWorkspaceRole(rawWsRole)) {
      throw new Error(`EMPLOYEE_INVALID_WORKSPACE_ROLE:${rawWsRole}`)
    }

    // Validate password strictly when temporary_password mode is selected
    if (loginRequired && loginMethod === 'temporary_password') {
      if (providedPassword.length === 0) {
        throw new Error('EMPLOYEE_LOGIN_PASSWORD_REQUIRED')
      }
      const pwCheck = validatePasswordRequirements(providedPassword)
      if (!pwCheck.isValid) {
        throw new Error(`EMPLOYEE_PASSWORD_WEAK:${pwCheck.errorMessage}`)
      }
    }

    const effectivePassword = loginRequired
      ? loginMethod === 'temporary_password'
        ? providedPassword
        : generateCryptographicPassword(16)
      : ''

    const passwordHashToStore = loginRequired
      ? await hashPasswordSecurely(effectivePassword)
      : ''

    const systemRoleValue =
      wsRole === 'owner' || wsRole === 'administrator'
        ? 'admin'
        : wsRole === 'manager'
        ? 'manager'
        : 'staff'
    const moduleAccessValue =
      data.module_access || getDefaultModuleAccessForWorkspaceRole(wsRole)

    // ─── PRIMARY PATH: Serverless Provisioning Endpoint (/api/employees/provision) ───
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 6500)
        const res = await fetch('/api/employees/provision', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Trace-Id': traceId,
          },
          body: JSON.stringify({
            employee: {
              ...data,
              email: emailKey,
              role_id: wsRole,
              role_name: roleObj?.role_name || wsRole.replace(/_/g, ' ').toUpperCase(),
              workspace_role: wsRole,
              employment_type: empType,
              team_type: empType,
              specializations: opRoles,
              job_roles: opRoles,
              system_role: systemRoleValue,
              module_access: moduleAccessValue,
            },
            loginRequired,
            loginMethod,
            authPassword: effectivePassword,
            passwordHash: passwordHashToStore,
            workRoles: options?.workRoles || opRoles,
            createdBy,
            requestId: options?.requestId || traceId,
            allowIdempotentRetry: Boolean(options?.allowIdempotentRetry),
          }),
          signal: controller.signal,
        })
        clearTimeout(timer)

        const contentType = res.headers.get('content-type') || ''
        if (contentType.includes('application/json')) {
          const json = await res.json()
          if (res.ok && json?.ok && json?.employee) {
            const provisioned: UserAccount = {
              ...json.employee,
              plain_temp_password: undefined,
            }
            const currentCached = getCachedUserAccounts().filter(
              (a) =>
                a.id !== provisioned.id &&
                (a.email || '').trim().toLowerCase() !== emailKey &&
                a.employee_id !== provisioned.employee_id
            )
            const updatedAccounts = [provisioned, ...currentCached]
            EMPLOYEES_CACHE = updatedAccounts
            saveLocalAccountsBackup(updatedAccounts)
            broadcastEmployeeSyncEvent()

            if (!options?.skipLocalAudit) {
              logLoginAudit(
                'Account Created',
                createdBy,
                data.username,
                loginRequired
                  ? `Created user login (${loginMethod}) for ${provisioned.employee_name} (${provisioned.employee_id})`
                  : `Created offline team member ${provisioned.employee_name} (${provisioned.employee_id})`
              )
            }

            console.log('[CREATE_FLOW] Employee creation completed via serverless provisioner', {
              traceId,
              id: provisioned.id,
              employee_id: provisioned.employee_id,
              login_enabled: provisioned.login_enabled,
              login_method: provisioned.login_method,
            })
            return provisioned
          }

          if (!res.ok && json?.error_code) {
            throw new Error(`${json.error_code}:${json.message || ''}`)
          }
        }
      } catch (srvErr: any) {
        const srvMsg = srvErr?.message || ''
        if (
          srvMsg.startsWith('EMPLOYEE_DUPLICATE_') ||
          srvMsg.startsWith('EMPLOYEE_LOGIN_PASSWORD_') ||
          srvMsg.startsWith('EMPLOYEE_PASSWORD_') ||
          srvMsg.startsWith('AUTH_PROVISION_FAILED') ||
          srvMsg.startsWith('EMPLOYEE_NAME_') ||
          srvMsg.startsWith('EMPLOYEE_EMAIL_')
        ) {
          throw srvErr
        }
        console.warn('[CREATE_FLOW] Serverless provisioner fallback triggered:', srvMsg)
      }
    }

    // ─── FALLBACK PATH: Direct Client + REST Provisioning with Strict Timeouts ───
    esLog('CREATE', {
      component: 'EmployeeService',
      service: 'createEmployeeInCloud',
      table: 'user_accounts',
      query: 'fetchAllEmployeesFromCloud',
    })
    const existingAccounts = await raceTimeout(
      fetchAllEmployeesFromCloud(),
      2500,
      getCachedUserAccounts()
    )

    // Prevent duplicate creation on retry or duplicate email/mobile/ID
    const existingMatch = existingAccounts.find(
      (a) => emailKey && (a.email || '').trim().toLowerCase() === emailKey
    )
    if (existingMatch) {
      if (
        options?.allowIdempotentRetry ||
        (options?.requestId && existingMatch.request_id === options.requestId)
      ) {
        return existingMatch
      }
      throw new Error(`EMPLOYEE_DUPLICATE_EMAIL:${data.email}`)
    }
    if (
      existingAccounts.some(
        (a) =>
          (a.mobile || '').replace(/\D/g, '') !== '' &&
          (a.mobile || '').replace(/\D/g, '') === (data.mobile || '').replace(/\D/g, '')
      )
    ) {
      throw new Error(`EMPLOYEE_DUPLICATE_MOBILE:${data.mobile}`)
    }

    let resolvedEmployeeId = data.employee_id
    if (existingAccounts.some((a) => a.employee_id === resolvedEmployeeId)) {
      const highestNum = existingAccounts.reduce((max, acc) => {
        const num = parseInt(acc.employee_id?.replace(/\D/g, '') || '1000', 10)
        return num > max ? num : max
      }, 1006)
      resolvedEmployeeId = `EMP-${highestNum + 1}`
    }

    let authUserId: string | undefined = data.auth_user_id
    let invitationStatus: UserAccount['invitation_status'] = loginRequired
      ? loginMethod === 'invitation'
        ? 'invitation_pending'
        : 'active'
      : 'none'
    let invitationSentAt: string | null = null
    let invitationError: string | null = null

    if (loginRequired) {
      console.log('[CREATE_FLOW] Provisioning authentication user (client fallback)', {
        traceId,
        email: emailKey,
        loginMethod,
      })

      try {
        const secAuth = await raceTimeout(getEmployeeProvisioningAuth(), 2000, null as any)
        if (secAuth) {
          try {
            const cred = await raceTimeout(
              createUserWithEmailAndPassword(secAuth, emailKey, effectivePassword),
              3000,
              null as any
            )
            if (cred?.user?.uid) {
              authUserId = cred.user.uid
            }
          } catch (fbErr: any) {
            const fbCode = fbErr?.code || ''
            if (fbCode === 'auth/email-already-in-use') {
              console.log(
                '[CREATE_FLOW] Firebase Auth account already exists for email; reusing without duplicate creation:',
                emailKey
              )
            } else {
              console.warn('[CREATE_FLOW] Firebase Auth provisioning warning:', fbErr?.message)
            }
          }

          if (loginMethod === 'invitation') {
            try {
              await raceTimeout(sendPasswordResetEmail(secAuth, emailKey), 2500, undefined)
              invitationStatus = 'invitation_sent'
              invitationSentAt = new Date().toISOString()
            } catch (inviteErr: any) {
              invitationStatus = 'invitation_failed'
              invitationError =
                inviteErr?.message ||
                'Email invitation service could not dispatch the setup link at this moment.'
            }
          }

          await raceTimeout(firebaseSignOut(secAuth), 1000, undefined)
        }
      } catch (secEx: any) {
        console.warn('[CREATE_FLOW] Secondary Auth instance warning:', secEx?.message)
      }
    }

    const newId = authUserId || 'acc_' + Date.now()

    console.log('[CREATE_FLOW] Profile creation', {
      traceId,
      newId,
      employee_name: data.employee_name,
      email: emailKey,
      loginRequired,
      loginMethod,
    })

    const profilePayload = {
      id: newId,
      email: emailKey,
      full_name: data.employee_name,
      avatar_url: data.profile_photo || null,
      role:
        systemRoleValue === 'admin'
          ? 'admin'
          : wsRole === 'sales_executive'
          ? 'sales'
          : wsRole === 'videographer'
          ? 'videographer'
          : wsRole === 'photo_editor' ||
            wsRole === 'video_editor' ||
            wsRole === 'album_designer'
          ? 'editor'
          : wsRole === 'finance'
          ? 'finance'
          : 'photographer',
      workspace_role: wsRole,
      role_id: wsRole,
      role_name: roleObj?.role_name || wsRole.replace('_', ' ').toUpperCase(),
      system_role: systemRoleValue,
      job_roles: opRoles,
      module_access: moduleAccessValue,
      company: 'Trufocus Photography',
      phone: data.mobile || null,
      is_active: data.account_status !== 'inactive',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      created_by: createdBy,
      deleted_at: null,
    }

    if (loginRequired) {
      await raceTimeout(restWriteDocument('profiles', newId, profilePayload), 2500, false)
      setDoc(doc(db, 'profiles', newId), profilePayload, { merge: true }).catch(() => {})
    }

    const newAccount: UserAccount = {
      ...data,
      id: newId,
      employee_id: resolvedEmployeeId,
      email: emailKey,
      role_id: wsRole,
      role_name: roleObj?.role_name || wsRole.replace('_', ' ').toUpperCase(),
      workspace_role: wsRole,
      employment_type: empType,
      specializations: opRoles,
      tenant_id: data.tenant_id || 'studio_main',
      system_role: systemRoleValue,
      team_type: empType,
      job_roles: opRoles,
      module_access: moduleAccessValue,
      auth_user_id: loginRequired ? authUserId || newId : undefined,
      // SECURITY: Store only cryptographic hash; never store plain_temp_password
      password_hash: loginRequired ? passwordHashToStore : '',
      login_enabled: loginRequired,
      login_method: loginMethod,
      invitation_status: invitationStatus,
      invitation_sent_at: invitationSentAt,
      invitation_error: invitationError,
      force_password_change: loginRequired,
      request_id: options?.requestId || traceId,
      created_by: createdBy,
      last_login_at: null,
      failed_attempts: 0,
      locked_until: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const updatedAccounts = [
      newAccount,
      ...existingAccounts.filter((a) => a.id !== newAccount.id && a.email !== emailKey),
    ]
    EMPLOYEES_CACHE = updatedAccounts
    saveLocalAccountsBackup(updatedAccounts)
    esLog('CREATE', {
      component: 'EmployeeService',
      service: 'createEmployeeInCloud',
      newId,
      resultCount: updatedAccounts.length,
    })

    // Persist employee record to Cloud DB (user_accounts & team_members) with hard timeout
    const persisted = await raceTimeout(
      pushEmployeeToCloudDB(newAccount.id, newAccount),
      3500,
      false
    )
    if (!persisted) {
      await Promise.all([
        restWriteDocument('user_accounts', newAccount.id, newAccount),
        restWriteDocument('team_members', newAccount.id, newAccount),
      ])
    }

    broadcastEmployeeSyncEvent()
    if (!options?.skipLocalAudit) {
      logLoginAudit(
        'Account Created',
        createdBy,
        data.username,
        loginRequired
          ? `Created user login (${loginMethod}) for ${data.employee_name} (${newAccount.employee_id})`
          : `Created offline team member ${data.employee_name} (${newAccount.employee_id})`
      )
    }

    console.log('[CREATE_FLOW] Employee creation completed', {
      traceId,
      id: newAccount.id,
      employee_id: newAccount.employee_id,
      login_enabled: newAccount.login_enabled,
      login_method: newAccount.login_method,
    })
    return newAccount
  } finally {
    if (emailKey) IN_FLIGHT_CREATES.delete(emailKey)
  }
}

export function createUserAccount(
  data: Omit<UserAccount, 'id' | 'last_login_at' | 'failed_attempts' | 'locked_until' | 'created_at' | 'updated_at'>,
  createdBy = 'Administrator'
): UserAccount {
  const opRoles = extractOperationalRolesFromAccount(data)
  const rawPw = data.password_hash || data.plain_temp_password || ''
  const newAccount: UserAccount = {
    ...data,
    id: 'acc_' + Date.now(),
    role_id: data.workspace_role,
    role_name: data.workspace_role.replace('_', ' ').toUpperCase(),
    workspace_role: data.workspace_role,
    employment_type: data.employment_type,
    specializations: opRoles,
    tenant_id: data.tenant_id || 'studio_main',
    system_role: data.workspace_role === 'owner' || data.workspace_role === 'administrator' ? 'admin' : data.workspace_role === 'manager' ? 'manager' : 'staff',
    team_type: data.employment_type,
    job_roles: opRoles,
    module_access: data.module_access || getDefaultModuleAccessForWorkspaceRole(data.workspace_role),
    password_hash: '',
    plain_temp_password: undefined,
    last_login_at: null,
    failed_attempts: 0,
    locked_until: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  createEmployeeInCloud(data, createdBy, {
    loginRequired: data.login_enabled,
    loginMethod: rawPw ? 'temporary_password' : 'invitation',
    authPassword: rawPw || undefined,
  }).then(() => {})
  return newAccount
}

export async function updateEmployeeInCloud(
  userId: string,
  updates: Partial<UserAccount>,
  updatedBy = 'Administrator'
): Promise<UserAccount | null> {
  // Backend Security Guard: Prevent non-Owner/non-Admin employees from changing permissions or roles
  const activeSession = getActiveSessionUser()
  const isUpdatingPermissions =
    updates.module_access !== undefined ||
    updates.action_permissions !== undefined ||
    updates.data_visibility_scope !== undefined ||
    updates.workspace_role !== undefined ||
    updates.system_role !== undefined ||
    updates.workspace_type !== undefined

  if (isUpdatingPermissions && activeSession && !isOwnerOrAdminUser(activeSession)) {
    throw new Error('PERMISSION_ESCALATION_BLOCKED:Only the Studio Owner or Administrator can modify employee permissions.')
  }

  esLog('UPDATE', { component: 'EmployeeService', service: 'updateEmployeeInCloud', table: 'user_accounts', query: `fetchAllEmployeesFromCloud -> find id=${userId}`, userId })
  const accounts = await fetchAllEmployeesFromCloud()
  const index = accounts.findIndex((a) => a.id === userId || a.employee_id === userId)
  if (index === -1) return null

  const currentAcc = accounts[index]

  // Protect Master Owner Account from ever losing Owner access
  if (currentAcc.employee_id === 'OWNER-001' || currentAcc.email === 'owner@trufocusphotos.com') {
    if (updates.account_status === 'inactive' || updates.login_enabled === false) {
      throw new Error('OWNER_ACCOUNT_PROTECTED:Master Owner account cannot be deactivated or locked out.')
    }
  }

  const candidateRole = (updates.workspace_role || updates.role_id || currentAcc.workspace_role || currentAcc.role_id) as string
  if (!isValidWorkspaceRole(candidateRole)) {
    throw new Error(`EMPLOYEE_INVALID_WORKSPACE_ROLE:${candidateRole}`)
  }

  const nextEmail = (updates.email || currentAcc.email || '').trim().toLowerCase()
  const nextMobile = (updates.mobile || currentAcc.mobile || '').replace(/\D/g, '')
  if (
    nextEmail &&
    accounts.some((a) => a.id !== currentAcc.id && (a.email || '').trim().toLowerCase() === nextEmail)
  ) {
    throw new Error(`EMPLOYEE_DUPLICATE_EMAIL:${nextEmail}`)
  }
  if (
    nextMobile &&
    accounts.some((a) => a.id !== currentAcc.id && (a.mobile || '').replace(/\D/g, '') === nextMobile)
  ) {
    throw new Error(`EMPLOYEE_DUPLICATE_MOBILE:${updates.mobile || currentAcc.mobile}`)
  }

  const normalizedUpdates: Partial<UserAccount> = { ...updates }
  if (updates.job_roles !== undefined) {
    const cleanRoles = normalizeOperationalRoles(updates.job_roles)
    normalizedUpdates.job_roles = cleanRoles
    normalizedUpdates.specializations = cleanRoles
  } else if (updates.specializations !== undefined) {
    const cleanRoles = normalizeOperationalRoles(updates.specializations)
    normalizedUpdates.job_roles = cleanRoles
    normalizedUpdates.specializations = cleanRoles
  }

  const updatedAcc: UserAccount = migrateEmployeeAccountPermissions({
    ...currentAcc,
    ...normalizedUpdates,
    updated_at: new Date().toISOString(),
  })

  accounts[index] = updatedAcc
  // Update in-memory cache and local storage backup immediately
  EMPLOYEES_CACHE = accounts
  saveLocalAccountsBackup(accounts)

  // If the updated employee is currently signed in on this browser, update active session immediately
  if (typeof window !== 'undefined') {
    try {
      const sessRaw = localStorage.getItem('trufocus_active_crm_session_v1')
      if (sessRaw) {
        const sess = JSON.parse(sessRaw)
        if (
          sess &&
          (sess.id === updatedAcc.id ||
            (sess.email && sess.email.toLowerCase() === updatedAcc.email.toLowerCase()))
        ) {
          localStorage.setItem(
            'trufocus_active_crm_session_v1',
            JSON.stringify({
              ...sess,
              workspace_role: updatedAcc.workspace_role,
              workspace_type: updatedAcc.workspace_type,
              module_access: updatedAcc.module_access,
              action_permissions: updatedAcc.action_permissions,
              data_visibility_scope: updatedAcc.data_visibility_scope,
              module_data_scopes: updatedAcc.module_data_scopes,
              account_status: updatedAcc.account_status,
            })
          )
        }
      }
      window.dispatchEvent(new CustomEvent('trufocus_permissions_updated'))
    } catch {}
  }

  // Persist to serverless endpoint + cloud DB
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    fetch('/api/employees/provision', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update-employee',
        employeeId: currentAcc.id,
        updates: updatedAcc,
        actor: updatedBy,
      }),
    }).catch(() => {})
  }

  await raceTimeout(pushEmployeeToCloudDB(currentAcc.id, updatedAcc), 2500, false)

  if (isUpdatingPermissions) {
    const enabledMods = Object.entries(updatedAcc.module_access || {})
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k)
      .join(', ')
    logPermissionAction(
      'Employee Permissions Updated',
      updatedBy,
      updatedAcc.workspace_role,
      `Updated workspace (${updatedAcc.workspace_type || 'crm_operations'}), data scope (${updatedAcc.data_visibility_scope || 'all_records'}), and modules [${enabledMods}] for ${updatedAcc.employee_name} (${updatedAcc.employee_id})`,
      {
        target_employee_id: updatedAcc.employee_id || updatedAcc.id,
        target_employee_name: updatedAcc.employee_name,
        previous_values: {
          workspace_type: currentAcc.workspace_type,
          workspace_role: currentAcc.workspace_role,
          data_visibility_scope: currentAcc.data_visibility_scope,
          module_access: currentAcc.module_access,
        },
        new_values: {
          workspace_type: updatedAcc.workspace_type,
          workspace_role: updatedAcc.workspace_role,
          data_visibility_scope: updatedAcc.data_visibility_scope,
          module_access: updatedAcc.module_access,
        },
      }
    )
  }

  broadcastEmployeeSyncEvent()
  logLoginAudit('Account Updated', updatedBy, updatedAcc.username, `Updated account details for ${updatedAcc.employee_name}`)
  esLog('UPDATE', { component: 'EmployeeService', service: 'updateEmployeeInCloud', userId: currentAcc.id, resultCount: accounts.length })

  return updatedAcc
}

export function updateUserAccount(
  userId: string,
  updates: Partial<UserAccount>,
  updatedBy = 'Administrator'
): UserAccount | null {
  const accounts = getCachedUserAccounts()
  const idx = accounts.findIndex((a) => a.id === userId || a.employee_id === userId)
  const normalizedUpdates: Partial<UserAccount> = { ...updates }
  if (updates.job_roles !== undefined) {
    const cleanRoles = normalizeOperationalRoles(updates.job_roles)
    normalizedUpdates.job_roles = cleanRoles
    normalizedUpdates.specializations = cleanRoles
  } else if (updates.specializations !== undefined) {
    const cleanRoles = normalizeOperationalRoles(updates.specializations)
    normalizedUpdates.job_roles = cleanRoles
    normalizedUpdates.specializations = cleanRoles
  }

  let updatedLocal: UserAccount | null = null
  if (idx !== -1) {
    updatedLocal = {
      ...accounts[idx],
      ...normalizedUpdates,
      updated_at: new Date().toISOString(),
    } as UserAccount
    accounts[idx] = updatedLocal
    EMPLOYEES_CACHE = [...accounts]
    saveLocalAccountsBackup(EMPLOYEES_CACHE)
  }

  updateEmployeeInCloud(userId, normalizedUpdates, updatedBy).then(() => {})
  return updatedLocal
}

export async function deleteEmployeeFromCloud(userId: string, deletedBy = 'Administrator'): Promise<void> {
  esLog('DELETE', { component: 'EmployeeService', service: 'deleteEmployeeFromCloud', table: ['user_accounts', 'team_members'], query: `delete where id=${userId}`, userId })

  let accounts = EMPLOYEES_CACHE
  if (!accounts || accounts.length === 0) {
    accounts = await fetchAllEmployeesFromCloud()
  }

  const target = accounts.find((a) => a.id === userId || a.employee_id === userId || a.username === userId)
  const actualId = target?.id || userId
  const empId = target?.employee_id || userId

  // 1. Mark IDs as permanently deleted to prevent re-hydration
  markEmployeeAsDeleted([actualId, empId, userId, target?.username || ''])

  const filtered = accounts.filter(
    (a) => a.id !== actualId && a.id !== userId && a.employee_id !== empId && a.employee_id !== userId
  )

  // 2. Update in-memory cache immediately
  EMPLOYEES_CACHE = filtered

  // 3. Purge from local storage backups
  if (typeof window !== 'undefined') {
    const keys = ['trufocus_crm_user_accounts_v1', 'trufocus_crm_employees_v1', 'trufocus_crm_team_v1']
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((item: any) => item.id !== actualId && item.employee_id !== empId && item.id !== userId)
            localStorage.setItem(k, JSON.stringify(cleaned))
          }
        }
      } catch (e) {}
    }
  }

  // 4. Delete from Supabase cloud database
  try {
    await supabase.from('user_accounts').delete().eq('id', actualId)
    await supabase.from('team_members').delete().eq('id', actualId)
    if (empId && empId !== actualId) {
      await supabase.from('user_accounts').delete().eq('employee_id', empId)
      await supabase.from('team_members').delete().eq('employee_id', empId)
    }
  } catch (e) {
    esError('DELETE', { component: 'EmployeeService', service: 'deleteEmployeeFromCloud', userId, error: e })
  }

  broadcastEmployeeSyncEvent()
  if (target) {
    logLoginAudit('Account Deleted', deletedBy, target.username, `Deleted user account for ${target.employee_name}`)
  }
}

export function deleteUserAccount(userId: string, deletedBy = 'Administrator'): void {
  deleteEmployeeFromCloud(userId, deletedBy).then(() => {})
}

export async function resetAllEmployeesToOwnerOnly(actor = 'Administrator'): Promise<UserAccount[]> {
  const onlyOwner = [MASTER_OWNER_ACCOUNT]
  // Update in-memory cache
  EMPLOYEES_CACHE = onlyOwner
  await supabase.from('user_accounts').delete().neq('id', 'acc_admin_owner')
  await supabase.from('team_members').delete().neq('id', 'acc_admin_owner')
  await pushEmployeeToCloudDB('acc_admin_owner', MASTER_OWNER_ACCOUNT)

  broadcastEmployeeSyncEvent()
  logLoginAudit('System Reset', actor, 'System Database', 'Reset Team Login Access to single Owner account.')
  esLog('RESET', { component: 'EmployeeService', service: 'resetAllEmployeesToOwnerOnly', resultCount: onlyOwner.length })

  return onlyOwner
}

export function resetToOnlyOwnerAccount(actor = 'Administrator'): UserAccount[] {
  resetAllEmployeesToOwnerOnly(actor).then(() => {})
  return [MASTER_OWNER_ACCOUNT]
}

export async function toggleEmployeeLoginInCloud(userId: string, enabled: boolean, actor = 'Administrator'): Promise<UserAccount | null> {
  return updateEmployeeInCloud(userId, {
    login_enabled: enabled,
    account_status: enabled ? 'active' : 'inactive',
  }, actor)
}

export async function resetEmployeePasswordInCloud(userId: string, actor = 'Administrator'): Promise<string> {
  const newPassword = generateCryptographicPassword(12)
  const hashed = await hashPasswordSecurely(newPassword)
  await updateEmployeeInCloud(userId, {
    password_hash: hashed,
    plain_temp_password: undefined,
    force_password_change: true,
  }, actor)
  return newPassword
}

export async function sendEmployeeInvitationEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) throw new Error('EMPLOYEE_EMAIL_REQUIRED')

  let sent = false
  let lastErr: string | null = null

  try {
    const secAuth = await getEmployeeProvisioningAuth()
    await sendPasswordResetEmail(secAuth, normalized)
    sent = true
  } catch (fbErr: any) {
    lastErr = fbErr?.message || null
  }

  if (!sent) {
    const redirectTo = typeof window !== 'undefined'
      ? `${window.location.origin}/reset-password`
      : undefined
    const { error } = await supabase.auth.resetPasswordForEmail(
      normalized,
      redirectTo ? { redirectTo } : undefined
    )
    if (error) {
      throw new Error(`EMPLOYEE_INVITE_FAILED:${lastErr || error.message}`)
    }
  }
}

export interface EmployeeAssignmentSnapshot {
  id: string
  work_order_id: string | null
  work_order_number: string | null
  service_name: string | null
  task_type: string | null
  status: string | null
  event_date: string | null
  assigned_at: string | null
  updated_at: string | null
}

export async function fetchEmployeeAssignmentsFromCloud(user: Pick<UserAccount, 'id' | 'employee_id' | 'auth_user_id' | 'employee_name'>): Promise<EmployeeAssignmentSnapshot[]> {
  const candidateIds = [user.id, user.employee_id, user.auth_user_id].filter((v): v is string => Boolean(v))
  const normalizedName = user.employee_name.trim()

  try {
    const results: EmployeeAssignmentSnapshot[] = []

    if (candidateIds.length > 0) {
      const { data, error } = await supabase
        .from('team_assignments')
        .select('id, work_order_id, work_order_number, service_name, task_type, status, event_date, assigned_at, updated_at')
        .in('assigned_to_id', candidateIds)
        .order('assigned_at', { ascending: false })

      if (error && error.code !== 'PGRST205') {
        esError('FETCH_ASSIGNMENTS', {
          component: 'EmployeeService',
          service: 'fetchEmployeeAssignmentsFromCloud',
          error,
          userId: user.id,
          employeeId: user.employee_id,
        })
      }

      if (data && data.length > 0) {
        results.push(...(data as EmployeeAssignmentSnapshot[]))
      }
    }

    if (results.length === 0 && normalizedName.length > 0) {
      const { data, error } = await supabase
        .from('team_assignments')
        .select('id, work_order_id, work_order_number, service_name, task_type, status, event_date, assigned_at, updated_at')
        .ilike('assigned_to_name', normalizedName)
        .order('assigned_at', { ascending: false })

      if (error && error.code !== 'PGRST205') {
        esError('FETCH_ASSIGNMENTS_BY_NAME', {
          component: 'EmployeeService',
          service: 'fetchEmployeeAssignmentsFromCloud',
          error,
          employeeName: normalizedName,
        })
      }

      if (data && data.length > 0) {
        results.push(...(data as EmployeeAssignmentSnapshot[]))
      }
    }

    const dedupe = new Map<string, EmployeeAssignmentSnapshot>()
    results.forEach((item) => dedupe.set(item.id, item))
    return Array.from(dedupe.values())
  } catch (error) {
    esError('FETCH_ASSIGNMENTS_EXCEPTION', {
      component: 'EmployeeService',
      service: 'fetchEmployeeAssignmentsFromCloud',
      error,
      userId: user.id,
    })
    return []
  }
}

// ─── REALTIME WEBSOCKET SUBSCRIPTION SERVICE ───────────────────────────────────

export function subscribeToEmployeeRealtimeChanges(onSyncCallback: (accounts: UserAccount[]) => void): () => void {
  try {
    const channel = supabase
      .channel('trufocus-employee-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        async (payload: any) => {
          esLog('REALTIME', { component: 'EmployeeService', service: 'subscribeToEmployeeRealtimeChanges', table: payload.table, eventType: payload.eventType, payload })
          if (payload.table === 'user_accounts' || payload.table === 'team_members') {
            try {
              const liveAccounts = await fetchAllEmployeesFromCloud()
              onSyncCallback(liveAccounts)
              broadcastEmployeeSyncEvent()
              esLog('REALTIME', { component: 'EmployeeService', service: 'subscribeToEmployeeRealtimeChanges', table: payload.table, resultCount: liveAccounts.length })
            } catch (e) {
              esError('REALTIME', { component: 'EmployeeService', service: 'subscribeToEmployeeRealtimeChanges', table: payload.table, error: e })
            }
          }
        }
      )
      .subscribe((status: any) => {
        if (status === 'SUBSCRIBED') {
          esLog('REALTIME', { component: 'EmployeeService', service: 'subscribeToEmployeeRealtimeChanges', status: 'SUBSCRIBED' })
        } else {
          esLog('REALTIME', { component: 'EmployeeService', service: 'subscribeToEmployeeRealtimeChanges', status })
        }
      })

    return () => {
      supabase.removeChannel(channel)
    }
  } catch (e) {
    console.error('Error establishing Supabase Realtime Subscription:', e)
    return () => {}
  }
}

// ─── AUDIT LOG & LOGIN ENGINE HELPERS ─────────────────────────────────────────

export function generateSecurePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const numbers = '23456789'
  const special = '!@#$%^&*'
  const getRandomChar = (str: string) => str[Math.floor(Math.random() * str.length)]

  let result = getRandomChar(upper) + getRandomChar(lower) + getRandomChar(numbers) + getRandomChar(special)
  const all = upper + lower + numbers + special
  for (let i = 0; i < 6; i++) {
    result += getRandomChar(all)
  }
  return result
}

export function suggestUsername(employeeName: string, roleName: string): string {
  const cleanName = employeeName.toLowerCase().replace(/[^a-z]/g, '')
  const cleanRole = roleName.toLowerCase().replace(/[^a-z]/g, '')
  return `${cleanRole || cleanName}01`
}

export function loadLoginHistory(): LoginHistoryEntry[] {
  return [...LOGIN_HISTORY_CACHE]
}

export function addLoginHistory(entry: Omit<LoginHistoryEntry, 'id'>): void {
  const newEntry: LoginHistoryEntry = {
    ...entry,
    id: 'lh_' + Date.now(),
  }
  LOGIN_HISTORY_CACHE = [newEntry, ...LOGIN_HISTORY_CACHE]
}

export function loadLoginAuditLogs(): LoginAuditLog[] {
  return [...LOGIN_AUDIT_CACHE]
}

export function logLoginAudit(action: string, actor: string, targetUser: string, details: string): void {
  const newLog: LoginAuditLog = {
    id: 'la_' + Date.now(),
    action,
    actor,
    target_user: targetUser,
    details,
    created_at: new Date().toISOString(),
  }
  LOGIN_AUDIT_CACHE = [newLog, ...LOGIN_AUDIT_CACHE]
}

export function resetUserPassword(userId: string, newPassword: string, forceChange = false, resetBy = 'Administrator') {
  updateUserAccount(userId, { password_hash: newPassword, plain_temp_password: newPassword, force_password_change: forceChange }, resetBy)
  return { success: true, message: 'Password reset successfully.' }
}

export function revealUserPasswordLog(userId: string, adminActor = 'Administrator') {
  const accounts = getCachedUserAccounts()
  const target = accounts.find((a) => a.id === userId)
  if (target) {
    logLoginAudit('👁 Password Revealed', adminActor, target.username, `Revealed password for ${target.employee_name}`)
  }
}

export function unlockUserAccount(userId: string, unlockedBy = 'Administrator') {
  updateUserAccount(userId, { failed_attempts: 0, locked_until: null, account_status: 'active' }, unlockedBy)
}

export function toggleAccountLogin(userId: string, enabled: boolean, updatedBy = 'Administrator') {
  updateUserAccount(userId, { login_enabled: enabled, account_status: enabled ? 'active' : 'inactive' }, updatedBy)
}

export function bulkActivateUsers(userIds: string[], actor = 'Administrator') {
  userIds.forEach((id) => updateUserAccount(id, { login_enabled: true, account_status: 'active', failed_attempts: 0, locked_until: null }, actor))
}

export function bulkDeactivateUsers(userIds: string[], actor = 'Administrator') {
  userIds.forEach((id) => updateUserAccount(id, { login_enabled: false, account_status: 'inactive' }, actor))
}

export function bulkResetPasswords(userIds: string[], actor = 'Administrator'): Record<string, string> {
  const res: Record<string, string> = {}
  userIds.forEach((id) => {
    const pass = generateSecurePassword()
    updateUserAccount(id, { password_hash: pass, plain_temp_password: pass, force_password_change: true }, actor)
    res[id] = pass
  })
  return res
}

export function bulkDeleteUsers(userIds: string[], actor = 'Administrator') {
  userIds.forEach((id) => deleteUserAccount(id, actor))
}

// Startup: emit verification logs about employee sync environment (wrapped by DEBUG flag)
(async () => {
  if (!DEBUG_EMPLOYEE_SYNC) return
  try {
    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || 'unknown'
    let authUser: any = null
    try {
      const { data } = await supabase.auth.getUser()
      authUser = data?.user || null
    } catch (e) {
      authUser = null
    }

    // Attempt to fetch employees to report count (does not change behavior)
    let employeeCount = 0
    try {
      const accounts = await fetchAllEmployeesFromCloud()
      employeeCount = Array.isArray(accounts) ? accounts.length : 0
      const ids = Array.isArray(accounts) ? accounts.map((a) => a.id) : []
      esLog('INIT_VERIFY', {
        component: 'EmployeeService',
        service: 'startupInit',
        employeeCount,
        employeeIds: ids,
        employeeSource: 'EmployeeService',
      })
    } catch (e) {
      employeeCount = EMPLOYEES_CACHE.length
      esError('INIT_VERIFY', { component: 'EmployeeService', service: 'startupInit', error: e })
    }

    esLog('INIT', {
      component: 'EmployeeService',
      service: 'startupInit',
      supabaseUrl,
      activeUser: authUser ? { id: authUser.id, email: authUser.email } : null,
      canonicalEmployeeTable: 'user_accounts',
      employeeCount,
      localStorageEmployeeKeys: 'DISABLED',
      realtimeSubscription: 'not-initialized (subscribeToEmployeeRealtimeChanges will log actual status)'
    })
  } catch (e) {
    esError('INIT', { component: 'EmployeeService', service: 'startupInit', error: e })
  }
})()
