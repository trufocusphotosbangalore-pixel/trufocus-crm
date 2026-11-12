import type { RolePermissionConfig } from '@/types/teamAccess'
import { loadAllRoleConfigs } from './permissionService'
import { pushEntityToCloud } from './cloudSyncService'
import {
  getCachedUserAccounts,
  extractOperationalRolesFromAccount,
  updateUserAccount,
} from './employeeService'

export interface EmployeeWorkRoleRecord {
  id: string
  employee_id: string
  role_id: string
  assigned_by: string
  assigned_at: string
  is_active: boolean
}

const STORAGE_KEY = 'trufocus_crm_employee_work_roles_v1'

function broadcastSync() {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('trufocus_employee_work_roles_updated'))
      window.dispatchEvent(new CustomEvent('trufocus_employee_updated'))
    }
  } catch (e) {
    console.error('Error broadcasting work roles sync:', e)
  }
}

function resolveRoleConfig(token: string, allRoles: RolePermissionConfig[]): RolePermissionConfig | null {
  const trimmed = (token || '').trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  const matched = allRoles.find(
    (r) => r.role_id.toLowerCase() === lower || r.role_name.toLowerCase() === lower
  )
  if (matched) return matched

  const baseRole = allRoles[0]
  const slug = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || lower
  return {
    ...(baseRole || {}),
    role_id: slug,
    role_name: trimmed,
    production_stage: 'on_production',
    is_default: false,
    is_custom: true,
    description: `Operational work role: ${trimmed}`,
  } as RolePermissionConfig
}

// Seed default initial work roles mapping from canonical employee accounts
function seedInitialWorkRoles(): EmployeeWorkRoleRecord[] {
  const allRoles = loadAllRoleConfigs()
  const findId = (name: string) =>
    allRoles.find((r) => r.role_name.toLowerCase() === name.toLowerCase() || r.role_id.toLowerCase() === name.toLowerCase())?.role_id || name

  const now = new Date().toISOString()
  return [
    // Admin Owner
    { id: 'ewr_1', employee_id: 'acc_admin_owner', role_id: findId('Manager'), assigned_by: 'System', assigned_at: now, is_active: true },
    { id: 'ewr_2', employee_id: 'acc_admin_owner', role_id: findId('Creative Director'), assigned_by: 'System', assigned_at: now, is_active: true },
    // Murali (EMP-1005)
    { id: 'ewr_murali_1', employee_id: 'acc_murali_1005', role_id: findId('Candid Videographer'), assigned_by: 'System', assigned_at: now, is_active: true },
    // Yesu (EMP-1006)
    { id: 'ewr_yesu_1', employee_id: 'acc_yesu_1006', role_id: findId('Video Editor'), assigned_by: 'System', assigned_at: now, is_active: true },
  ]
}

export function loadAllEmployeeWorkRoles(): EmployeeWorkRoleRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch (e) {
    console.error('Error loading employee work roles:', e)
  }

  const seeded = seedInitialWorkRoles()
  saveAllEmployeeWorkRoles(seeded)
  return seeded
}

export function saveAllEmployeeWorkRoles(records: EmployeeWorkRoleRecord[]): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records))
    pushEntityToCloud('employee_work_roles', 'main', records)
    broadcastSync()
  } catch (e) {
    console.error('Error saving employee work roles:', e)
  }
}

export function getWorkRolesForEmployee(employeeId: string): RolePermissionConfig[] {
  if (!employeeId) return []
  const allRoles = loadAllRoleConfigs()
  const accounts = getCachedUserAccounts()
  const emp = accounts.find((a) => a.id === employeeId || a.employee_id === employeeId)

  if (emp) {
    const opRoleNames = extractOperationalRolesFromAccount(emp)
    const resolved: RolePermissionConfig[] = []
    const seen = new Set<string>()
    for (const token of opRoleNames) {
      const cfg = resolveRoleConfig(token, allRoles)
      if (cfg && !seen.has(cfg.role_id)) {
        seen.add(cfg.role_id)
        resolved.push(cfg)
      }
    }
    return resolved
  }

  // Fallback to local work role records if employee cache is not yet hydrated
  const records = loadAllEmployeeWorkRoles()
  const activeTokens = records
    .filter((r) => r.employee_id === employeeId && r.is_active !== false)
    .map((r) => r.role_id)

  const resolved: RolePermissionConfig[] = []
  const seen = new Set<string>()
  for (const token of activeTokens) {
    const cfg = resolveRoleConfig(token, allRoles)
    if (cfg && !seen.has(cfg.role_id)) {
      seen.add(cfg.role_id)
      resolved.push(cfg)
    }
  }
  return resolved
}

export function getWorkRoleIdsForEmployee(employeeId: string): string[] {
  return getWorkRolesForEmployee(employeeId).map((r) => r.role_id)
}

export function syncEmployeeWorkRoles(
  employeeId: string,
  targetRoleIdsOrNames: string[],
  assignedBy = 'Admin'
): { addedCount: number; removedCount: number } {
  const allRoles = loadAllRoleConfigs()
  const resolvedConfigs: RolePermissionConfig[] = []
  const seenIds = new Set<string>()

  for (const token of targetRoleIdsOrNames || []) {
    const cfg = resolveRoleConfig(token, allRoles)
    if (cfg && !seenIds.has(cfg.role_id)) {
      seenIds.add(cfg.role_id)
      resolvedConfigs.push(cfg)
    }
  }

  const targetRoleIds = resolvedConfigs.map((r) => r.role_id)
  const targetRoleNames = resolvedConfigs.map((r) => r.role_name)

  const records = loadAllEmployeeWorkRoles()
  const existingRecords = records.filter((r) => r.employee_id === employeeId && r.is_active !== false)
  const existingRoleIds = new Set(existingRecords.map((r) => r.role_id))
  const targetSet = new Set(targetRoleIds)

  const toAdd = targetRoleIds.filter((id) => !existingRoleIds.has(id))
  const otherEmployeesRecords = records.filter((r) => r.employee_id !== employeeId)
  const keptEmployeeRecords = existingRecords.filter((r) => targetSet.has(r.role_id))

  const newRecords: EmployeeWorkRoleRecord[] = toAdd.map((roleId) => ({
    id: `ewr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    employee_id: employeeId,
    role_id: roleId,
    assigned_by: assignedBy,
    assigned_at: new Date().toISOString(),
    is_active: true,
  }))

  const finalRecords = [...otherEmployeesRecords, ...keptEmployeeRecords, ...newRecords]
  saveAllEmployeeWorkRoles(finalRecords)

  // Synchronize operational roles directly to the authoritative employee record in Supabase/Cloud DB
  // without modifying workspace_role, role_id, system_role, or module_access permissions.
  updateUserAccount(
    employeeId,
    {
      job_roles: targetRoleNames,
      specializations: targetRoleNames,
    },
    assignedBy
  )

  const removedCount = existingRecords.length - keptEmployeeRecords.length
  return { addedCount: toAdd.length, removedCount }
}

export function assignWorkRoleToEmployee(
  employeeId: string,
  roleId: string,
  assignedBy = 'Admin'
): void {
  const currentIds = getWorkRoleIdsForEmployee(employeeId)
  if (currentIds.includes(roleId)) return
  syncEmployeeWorkRoles(employeeId, [...currentIds, roleId], assignedBy)
}

export function removeWorkRoleFromEmployee(employeeId: string, roleId: string): void {
  const currentRoles = getWorkRolesForEmployee(employeeId)
  const remainingIds = currentRoles
    .filter((r) => r.role_id !== roleId && r.role_name.toLowerCase() !== roleId.toLowerCase())
    .map((r) => r.role_id)
  syncEmployeeWorkRoles(employeeId, remainingIds, 'Admin')
}

export function setEmployeeWorkRoles(employeeId: string, roleIds: string[], assignedBy = 'Admin'): void {
  syncEmployeeWorkRoles(employeeId, roleIds, assignedBy)
}
