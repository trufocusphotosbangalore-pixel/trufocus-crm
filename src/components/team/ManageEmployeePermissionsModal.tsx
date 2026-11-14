import { useState, useEffect } from 'react'
import {
  X,
  ShieldCheck,
  UserCheck,
  UserX,
  KeyRound,
  History,
  CheckCircle2,
  Camera,
  Briefcase,
  RefreshCw,
} from 'lucide-react'
import type { UserAccount, WorkspaceRole } from '@/types/teamLogin'
import type {
  CrmModuleId,
  DataVisibilityScope,
  EmployeeWorkspaceType,
  ModuleCrudPermission,
  PermissionTemplateId,
} from '@/types/teamAccess'
import {
  CRM_MODULE_REGISTRY,
  PERMISSION_TEMPLATES,
  buildEmptyActionPermissions,
  deriveModuleAccessBooleanMap,
  inferWorkspaceTypeForEmployee,
  loadPermissionAuditLogs,
  loadAllRoleConfigs,
  migrateEmployeeAccountPermissions,
} from '@/services/permissionService'
import { updateEmployeeInCloud } from '@/services/employeeService'
import {
  enableStaffPortal,
  disableStaffPortal,
  resetStaffPin,
  getStaffPortalRecord,
} from '@/services/crewAuthService'
import { getWorkRolesForEmployee, setEmployeeWorkRoles } from '@/services/employeeWorkRolesService'
import { hashPasswordSecurely, validatePasswordRequirements } from '@/utils/passwordSecurity'
import { EmployeePermissionMatrixEditor } from './EmployeePermissionMatrixEditor'
import { toast } from 'react-hot-toast'

interface ManageEmployeePermissionsModalProps {
  isOpen: boolean
  onClose: () => void
  employee: UserAccount | null
  onSaved: () => void
}

export function ManageEmployeePermissionsModal({
  isOpen,
  onClose,
  employee,
  onSaved,
}: ManageEmployeePermissionsModalProps) {
  const [activeTab, setActiveTab] = useState<'permissions' | 'login' | 'history'>('permissions')
  const [isSaving, setIsSaving] = useState(false)

  const [workspaceType, setWorkspaceType] = useState<EmployeeWorkspaceType>('crm_operations')
  const [selectedTemplate, setSelectedTemplate] = useState<PermissionTemplateId>('custom_employee')
  const [dataScope, setDataScope] = useState<DataVisibilityScope>('assigned_records')
  const [actionPermissions, setActionPermissions] = useState<
    Record<CrmModuleId, ModuleCrudPermission>
  >(() => buildEmptyActionPermissions('assigned_records'))
  const [loginEnabled, setLoginEnabled] = useState(true)
  const [accountStatus, setAccountStatus] = useState<'active' | 'inactive' | 'locked'>('active')
  const [crewPortalPin, setCrewPortalPin] = useState('1234')
  const [newTempPassword, setNewTempPassword] = useState('')
  const [selectedWorkRoles, setSelectedWorkRoles] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (isOpen && employee) {
      const migrated = migrateEmployeeAccountPermissions(employee)
      const wsType = inferWorkspaceTypeForEmployee(migrated)
      setWorkspaceType(wsType)
      setSelectedTemplate(migrated.permission_template || 'custom_employee')
      setDataScope(migrated.data_visibility_scope || 'assigned_records')
      setActionPermissions(
        (migrated.action_permissions as Record<CrmModuleId, ModuleCrudPermission>) ||
          buildEmptyActionPermissions(migrated.data_visibility_scope || 'assigned_records')
      )
      setLoginEnabled(migrated.login_enabled !== false)
      setAccountStatus(migrated.account_status || 'active')

      const portalRec = getStaffPortalRecord(employee.id)
      setCrewPortalPin(portalRec.active_pin || employee.crew_portal_pin || '1234')
      setNewTempPassword('')

      const assignedWr = getWorkRolesForEmployee(employee.id).map((r) => r.role_id)
      setSelectedWorkRoles(
        new Set(assignedWr.length > 0 ? assignedWr : employee.job_roles || [])
      )
      setActiveTab('permissions')
    }
  }, [isOpen, employee])

  if (!isOpen || !employee) return null

  const allWorkRoles = loadAllRoleConfigs()
  const auditLogs = loadPermissionAuditLogs().filter(
    (l) =>
      l.target_employee_id === employee.employee_id ||
      l.target_employee_id === employee.id ||
      l.target_employee_name === employee.employee_name ||
      l.details.toLowerCase().includes((employee.employee_name || '').toLowerCase())
  )

  const handleResetToRoleDefaults = () => {
    const roleStr = (employee.workspace_role || 'sales_executive').toLowerCase()
    const matchingTpl: PermissionTemplateId =
      roleStr === 'sales_executive'
        ? 'sales_executive'
        : roleStr === 'client_manager'
        ? 'client_coordinator'
        : roleStr === 'manager' || roleStr === 'administrator'
        ? 'operations_manager'
        : roleStr === 'finance'
        ? 'accountant'
        : 'custom_employee'

    const tpl = PERMISSION_TEMPLATES[matchingTpl]
    setSelectedTemplate(matchingTpl)
    setDataScope(tpl.default_data_scope)
    setActionPermissions({ ...tpl.action_permissions })
    toast.success(`Reset permissions to ${tpl.name} preset!`)
  }

  const handleSave = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      const moduleAccessMap =
        workspaceType === 'production_crew'
          ? {
              dashboard: false,
              inbox: false,
              enquiries: false,
              projects: false,
              work_orders: false,
              post_production: false,
              data: false,
              direct_sales: false,
              team: false,
              finances: false,
              client_requests: false,
              wedding_films: false,
              trufocus_ai: false,
              settings: false,
              reports: false,
              portal_management: false,
            }
          : deriveModuleAccessBooleanMap(actionPermissions)

      const updates: Partial<UserAccount> = {
        workspace_type: workspaceType,
        permission_template: selectedTemplate,
        data_visibility_scope: dataScope,
        action_permissions: actionPermissions,
        module_access: moduleAccessMap as any,
        login_enabled: loginEnabled,
        account_status: accountStatus,
        is_active: accountStatus === 'active',
        crew_portal_enabled: workspaceType === 'production_crew' && loginEnabled,
        crew_portal_pin: crewPortalPin,
        login_method: !loginEnabled
          ? 'offline'
          : workspaceType === 'production_crew'
          ? 'crew_portal'
          : employee.login_method === 'invitation'
          ? 'invitation'
          : 'temporary_password',
        job_roles: Array.from(selectedWorkRoles),
        specializations: Array.from(selectedWorkRoles),
      }

      if (newTempPassword.trim()) {
        const pwValid = validatePasswordRequirements(newTempPassword.trim())
        if (!pwValid.isValid) {
          toast.error(pwValid.errorMessage || 'Temporary password does not meet requirements.')
          setIsSaving(false)
          return
        }
        updates.password_hash = await hashPasswordSecurely(newTempPassword.trim())
        updates.force_password_change = true
      }

      if (workspaceType === 'production_crew') {
        if (loginEnabled) {
          enableStaffPortal(employee.id)
          if (crewPortalPin.trim().length >= 4) {
            resetStaffPin(employee.id, crewPortalPin.trim())
          }
        } else {
          disableStaffPortal(employee.id)
        }
      }

      setEmployeeWorkRoles(employee.id, Array.from(selectedWorkRoles))
      await updateEmployeeInCloud(employee.id, updates, 'Studio Owner')

      toast.success(
        `Saved access permissions & workspace settings for ${
          employee.employee_name || employee.full_name
        }!`
      )
      onSaved()
      onClose()
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update employee permissions.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs font-sans overflow-y-auto">
      <div className="bg-white rounded-3xl border border-gray-200 shadow-2xl w-full max-w-5xl overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-[#1E1B3A] to-[#2D2558] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="size-11 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-purple-200">
              <ShieldCheck size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">
                  Employee Access Control & Custom Permissions
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white/15 text-purple-200 font-mono text-[11px] font-bold">
                  {employee.employee_id}
                </span>
              </div>
              <p className="text-xs text-purple-200 mt-0.5">
                {employee.employee_name || employee.full_name} • {employee.email} •{' '}
                <span className="uppercase font-bold">
                  {workspaceType === 'production_crew'
                    ? 'Production Crew Portal'
                    : 'CRM Operations Staff'}
                </span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="size-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-gray-200 bg-gray-50 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {[
              { id: 'permissions', label: 'Workspace & Module Permissions', icon: ShieldCheck },
              { id: 'login', label: 'Login, Security & Work Roles', icon: KeyRound },
              {
                id: 'history',
                label: `Permission Audit History (${auditLogs.length})`,
                icon: History,
              },
            ].map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-4 py-2.5 text-xs font-extrabold rounded-t-xl border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#5B3FD9] text-[#5B3FD9] bg-white'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Icon size={14} /> {tab.label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={handleResetToRoleDefaults}
            className="mb-2 px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-gray-700 text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={12} /> Reset to Preset Defaults
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 text-xs">
          {activeTab === 'permissions' && (
            <div className="space-y-6">
              {/* Workspace Type Selector */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setWorkspaceType('crm_operations')}
                  className={`p-4 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                    workspaceType === 'crm_operations'
                      ? 'border-[#5B3FD9] bg-purple-50/50 ring-2 ring-[#5B3FD9]/15'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-extrabold text-sm text-gray-900">
                      <Briefcase size={16} className="text-[#5B3FD9]" /> CRM Operations Staff Login
                    </span>
                    {workspaceType === 'crm_operations' && (
                      <CheckCircle2 size={18} className="text-[#5B3FD9]" />
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Sales Executives, Client Coordinators, Enquiry/Work Order Managers, Accountants, and Operations Staff. Uses main CRM login with Owner-controlled module & action permissions.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspaceType('production_crew')}
                  className={`p-4 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                    workspaceType === 'production_crew'
                      ? 'border-[#5B3FD9] bg-purple-50/50 ring-2 ring-[#5B3FD9]/15'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-extrabold text-sm text-gray-900">
                      <Camera size={16} className="text-[#5B3FD9]" /> Production Crew Portal
                    </span>
                    {workspaceType === 'production_crew' && (
                      <CheckCircle2 size={18} className="text-[#5B3FD9]" />
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Photographers, Videographers, Cinematographers, Drone Pilots, and Editors. Uses the dedicated Trufocus Crew Portal (/crew/login) without CRM admin exposure.
                  </p>
                </button>
              </div>

              {workspaceType === 'crm_operations' ? (
                <EmployeePermissionMatrixEditor
                  selectedTemplate={selectedTemplate}
                  onTemplateChange={setSelectedTemplate}
                  dataVisibilityScope={dataScope}
                  onDataScopeChange={setDataScope}
                  actionPermissions={actionPermissions}
                  onActionPermissionsChange={setActionPermissions}
                  employeeName={employee.employee_name || employee.full_name}
                />
              ) : (
                <div className="p-6 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-extrabold text-indigo-950">
                        Production Crew Portal Configuration
                      </h4>
                      <p className="text-xs text-indigo-700 mt-0.5">
                        This employee accesses the Trufocus Crew Portal at{' '}
                        <code className="font-mono font-bold">/crew/login</code> to view assigned shoots, editing queues, schedules, and attendance.
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-indigo-600 text-white font-extrabold text-xs">
                      Crew Portal Active
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 rounded-xl bg-white border border-indigo-100">
                      <label className="block font-extrabold text-gray-800 mb-1">
                        Crew Portal 4-Digit PIN
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={crewPortalPin}
                        onChange={(e) => setCrewPortalPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full h-10 px-3 rounded-xl border border-gray-200 font-mono font-bold text-sm"
                      />
                    </div>
                    <div className="p-4 rounded-xl bg-white border border-indigo-100 flex flex-col justify-center">
                      <span className="font-extrabold text-gray-800">CRM Admin Isolation</span>
                      <span className="text-gray-500 text-[11px] mt-0.5">
                        All 15 CRM Admin modules (Finances, Enquiries, Settings, etc.) are automatically blocked for Production Crew Portal accounts.
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'login' && (
            <div className="space-y-6">
              {/* Account Status & Login Activation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50 space-y-3">
                  <span className="font-extrabold text-gray-900 uppercase text-[11px] block">
                    Login Access Status
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setLoginEnabled(true)}
                      className={`flex-1 py-2.5 px-3 rounded-xl border font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                        loginEnabled
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-gray-700 border-gray-200'
                      }`}
                    >
                      <UserCheck size={15} /> Login Enabled
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoginEnabled(false)}
                      className={`flex-1 py-2.5 px-3 rounded-xl border font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
                        !loginEnabled
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-gray-700 border-gray-200'
                      }`}
                    >
                      <UserX size={15} /> Directory Only (Offline)
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50 space-y-3">
                  <span className="font-extrabold text-gray-900 uppercase text-[11px] block">
                    Employee Account Status
                  </span>
                  <div className="flex items-center gap-3">
                    {(['active', 'inactive'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setAccountStatus(st)}
                        className={`flex-1 py-2.5 px-3 rounded-xl border font-extrabold uppercase cursor-pointer ${
                          accountStatus === st
                            ? st === 'active'
                              ? 'bg-[#5B3FD9] text-white border-[#5B3FD9]'
                              : 'bg-red-600 text-white border-red-600'
                            : 'bg-white text-gray-700 border-gray-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Password Reset */}
              {workspaceType === 'crm_operations' && loginEnabled && (
                <div className="p-4 rounded-2xl border border-gray-200 bg-white space-y-2">
                  <label className="font-extrabold text-gray-900 block">
                    Reset CRM Temporary Password (Optional)
                  </label>
                  <input
                    type="password"
                    placeholder="Enter new temporary password (min 8 chars, upper, lower, number, symbol)..."
                    value={newTempPassword}
                    onChange={(e) => setNewTempPassword(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-gray-50 font-medium"
                  />
                  <p className="text-[11px] text-gray-500">
                    Leave blank to keep the employee's current password unchanged. Setting a new temporary password requires password change at next login.
                  </p>
                </div>
              )}

              {/* Assigned Work Roles */}
              <div className="p-4 rounded-2xl border border-gray-200 bg-white space-y-3">
                <label className="font-extrabold text-gray-900 block">
                  Assigned Operational Work Roles ({selectedWorkRoles.size} selected)
                </label>
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1">
                  {allWorkRoles.map((role) => {
                    const checked =
                      selectedWorkRoles.has(role.role_id) || selectedWorkRoles.has(role.role_name)
                    return (
                      <button
                        key={role.role_id}
                        type="button"
                        onClick={() => {
                          const next = new Set(selectedWorkRoles)
                          if (next.has(role.role_id)) next.delete(role.role_id)
                          else if (next.has(role.role_name)) next.delete(role.role_name)
                          else next.add(role.role_name)
                          setSelectedWorkRoles(next)
                        }}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all cursor-pointer ${
                          checked
                            ? 'bg-[#5B3FD9] text-white border-[#5B3FD9]'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {role.role_name}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-3">
              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-gray-400 bg-gray-50 rounded-2xl border border-gray-200">
                  No permission change history recorded for this employee yet.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-4 rounded-2xl border border-gray-200 bg-white space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-gray-900">{log.action}</span>
                      <span className="font-mono text-[11px] text-gray-400">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-gray-600">{log.details}</p>
                    <p className="text-[11px] text-gray-400">
                      Actor: <strong className="text-gray-700">{log.actor}</strong>
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-gray-700 font-extrabold text-xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="px-6 py-2.5 rounded-xl bg-[#5B3FD9] hover:bg-[#4C34C3] text-white font-extrabold text-xs flex items-center gap-2 shadow-md shadow-[#5B3FD9]/20 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 size={16} />{' '}
            {isSaving ? 'Saving Permissions...' : 'Save Permissions & Access'}
          </button>
        </div>
      </div>
    </div>
  )
}

