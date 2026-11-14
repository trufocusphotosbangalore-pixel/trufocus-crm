import { useState, useEffect, useCallback } from 'react'
import type { CrmModuleId, PermissionActionKey, RolePermissionConfig } from '@/types/teamAccess'
import {
  loadAllRoleConfigs,
  getActiveRoleId,
  setActiveRoleId,
  canAccessModule as checkCanAccessModule,
  hasPermission as checkHasPermission,
  getEmployeeDataScope,
  filterRecordsByDataScope,
  getActiveSessionUser,
} from '@/services/permissionService'
import { useRealtimeSync } from './useRealtimeSync'

export function useTeamPermissions() {
  const [activeRoleId, setActiveRoleIdState] = useState<string>(getActiveRoleId())
  const [roles, setRoles] = useState<RolePermissionConfig[]>(loadAllRoleConfigs())
  const [, setTick] = useState(0)

  const refreshPermissions = useCallback(() => {
    setActiveRoleIdState(getActiveRoleId())
    setRoles(loadAllRoleConfigs())
    setTick((prev) => prev + 1)
  }, [])

  useRealtimeSync(refreshPermissions)

  useEffect(() => {
    const handleStorageChange = () => refreshPermissions()
    window.addEventListener('storage', handleStorageChange)
    window.addEventListener('trufocus_permissions_updated', handleStorageChange)
    window.addEventListener('trufocus_employee_updated', handleStorageChange)
    return () => {
      window.removeEventListener('storage', handleStorageChange)
      window.removeEventListener('trufocus_permissions_updated', handleStorageChange)
      window.removeEventListener('trufocus_employee_updated', handleStorageChange)
    }
  }, [refreshPermissions])

  const activeRoleConfig =
    roles.find((r) => r.role_id === activeRoleId) ||
    roles.find((r) => r.role_id === 'owner') ||
    roles[0]

  const setTestRole = (newRoleId: string) => {
    setActiveRoleId(newRoleId)
    setActiveRoleIdState(newRoleId)
  }

  const hasPermission = (
    module: CrmModuleId,
    action: PermissionActionKey = 'view'
  ): boolean => {
    const sessionUser = getActiveSessionUser()
    return checkHasPermission(module, action, sessionUser || activeRoleId)
  }

  const canAccessModule = (module: CrmModuleId): boolean => {
    const sessionUser = getActiveSessionUser()
    return checkCanAccessModule(module, sessionUser || activeRoleId)
  }

  return {
    activeRoleId,
    activeRoleConfig,
    allRoles: roles,
    setTestRole,
    hasPermission,
    canAccessModule,
    getEmployeeDataScope,
    filterRecordsByDataScope,
    refreshPermissions,
  }
}
