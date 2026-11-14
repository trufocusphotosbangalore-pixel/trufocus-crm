import type {
  CrmModuleId,
  CrmModuleRegistryEntry,
  DataVisibilityScope,
  EmployeeActionPermissionsMap,
  EmployeeWorkspaceType,
  ModuleCrudPermission,
  PermissionActionKey,
  PermissionTemplateDefinition,
  PermissionTemplateId,
} from '@/types/teamAccess'
import {
  getActiveRoleId as _getActiveRoleId,
  getRolePermissionConfig as _getRolePermissionConfig,
  getModulePermissions as _getModulePermissions,
  loadAllRoleConfigs as _loadAllRoleConfigs,
  saveAllRoleConfigs as _saveAllRoleConfigs,
  setActiveRoleId as _setActiveRoleId,
  loadUserAssignments as _loadUserAssignments,
  saveUserAssignments as _saveUserAssignments,
  loadAuditLogs as _loadAuditLogs,
  logPermissionAction as _logPermissionAction,
  duplicateRole as _duplicateRole,
  deleteRole as _deleteRole,
  renameRole as _renameRole,
  resetRoleToDefaults as _resetRoleToDefaults,
  createCustomRole as _createCustomRole,
} from './teamAccessStore'

export const CRM_MODULE_REGISTRY: CrmModuleRegistryEntry[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Studio overview, assigned metrics, schedule summary, and daily widgets',
    path: '/dashboard',
    supportedActions: ['view', 'export'],
    supportsDataScope: false,
  },
  {
    id: 'inbox',
    label: 'Inbox',
    description: 'Instagram DM unified inbox, customer messages, and lead conversion',
    path: '/inbox',
    supportedActions: ['view', 'reply', 'create', 'assign', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'enquiries',
    label: 'Enquiries',
    description: 'Inbound leads, client consultations, quotations, and follow-ups',
    path: '/enquiries',
    supportedActions: ['view', 'create', 'edit', 'delete', 'assign', 'approve', 'export'],
    supportsDataScope: true,
  },
  {
    id: 'work_orders',
    label: 'Work Orders',
    description: 'Confirmed bookings, events, shoot schedules, crew assignments, and deliverables',
    path: '/projects',
    supportedActions: ['view', 'create', 'edit', 'delete', 'assign', 'approve', 'export', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'post_production',
    label: 'Post Production',
    description: 'Photo/video editing queues, album design workflows, and QC approvals',
    path: '/post-production',
    supportedActions: ['view', 'create', 'edit', 'delete', 'assign', 'approve', 'export'],
    supportsDataScope: true,
  },
  {
    id: 'data',
    label: 'Data',
    description: 'RAW footage ingestion, storage drives, backup tracking, and archive indexing',
    path: '/data',
    supportedActions: ['view', 'create', 'edit', 'delete', 'assign', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'direct_sales',
    label: 'Direct Sales',
    description: 'Walk-in orders, frames, prints, instant billing, and counter sales',
    path: '/direct-sales',
    supportedActions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
    supportsDataScope: true,
  },
  {
    id: 'finances',
    label: 'Finances',
    description: 'Invoices, receipts, vendor payouts, studio ledger, and financial accounting',
    path: '/finances',
    supportedActions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'team',
    label: 'Team Workspace',
    description: 'Employee directory, attendance, work roles, and access permissions',
    path: '/team/directory',
    supportedActions: ['view', 'create', 'edit', 'delete', 'assign', 'approve', 'manage'],
    supportsDataScope: false,
  },
  {
    id: 'client_requests',
    label: 'Client Requests',
    description: 'Customer support tickets, revision requests, and delivery inquiries',
    path: '/client-requests',
    supportedActions: ['view', 'reply', 'create', 'edit', 'assign', 'approve'],
    supportsDataScope: true,
  },
  {
    id: 'wedding_films',
    label: 'Wedding Films Manager',
    description: 'Teasers, highlights, cinematic feature films, and gallery delivery links',
    path: '/post-production',
    supportedActions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
    supportsDataScope: true,
  },
  {
    id: 'trufocus_ai',
    label: 'Trufocus AI',
    description: 'AI assistant for drafting proposals, captions, schedules, and studio insights',
    path: '/ai',
    supportedActions: ['view', 'create', 'export'],
    supportsDataScope: false,
  },
  {
    id: 'reports',
    label: 'Reports',
    description: 'Business analytics, conversion metrics, revenue reports, and team utilization',
    path: '/reports',
    supportedActions: ['view', 'export', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'portal_management',
    label: 'Customer Portal Management',
    description: 'Client portal links, quotation approvals, and gallery publishing settings',
    path: '/settings',
    supportedActions: ['view', 'create', 'edit', 'approve', 'manage'],
    supportsDataScope: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Company profile, services, packages, integrations, and system configuration',
    path: '/settings',
    supportedActions: ['view', 'edit', 'manage'],
    supportsDataScope: false,
  },
]

export const DATA_VISIBILITY_SCOPE_LABELS: Record<
  DataVisibilityScope,
  { label: string; description: string }
> = {
  own_records: {
    label: 'Own Records Only',
    description: 'Employee can only view and manage records they created or own.',
  },
  assigned_records: {
    label: 'Assigned Records Only',
    description: 'Employee can only view and update records explicitly assigned to them.',
  },
  department_records: {
    label: 'Department Records',
    description: 'Employee can access records belonging to their assigned department.',
  },
  all_records: {
    label: 'All Company Records',
    description: 'Employee can view all studio records within their enabled modules.',
  },
}

export function makeModulePerm(
  opts: Partial<ModuleCrudPermission> = {},
  defaultScope: DataVisibilityScope = 'assigned_records'
): ModuleCrudPermission {
  const view = Boolean(opts.view)
  return {
    view,
    create: view ? Boolean(opts.create) : false,
    edit: view ? Boolean(opts.edit) : false,
    delete: view ? Boolean(opts.delete) : false,
    assign: view ? Boolean(opts.assign) : false,
    approve: view ? Boolean(opts.approve) : false,
    export_share: view ? Boolean(opts.export_share ?? opts.export) : false,
    export: view ? Boolean(opts.export ?? opts.export_share) : false,
    manage: view ? Boolean(opts.manage) : false,
    reply: view ? Boolean(opts.reply ?? opts.edit ?? opts.create) : false,
    data_scope: opts.data_scope || defaultScope,
  }
}

export function buildEmptyActionPermissions(
  defaultScope: DataVisibilityScope = 'assigned_records'
): Record<CrmModuleId, ModuleCrudPermission> {
  const allIds: CrmModuleId[] = [
    'dashboard',
    'inbox',
    'enquiries',
    'work_orders',
    'post_production',
    'data',
    'direct_sales',
    'finances',
    'team',
    'client_requests',
    'wedding_films',
    'trufocus_ai',
    'reports',
    'portal_management',
    'settings',
    'gallery',
    'documents',
    'analytics',
    'notifications',
  ]
  const out = {} as Record<CrmModuleId, ModuleCrudPermission>
  for (const id of allIds) {
    out[id] = makeModulePerm({ view: id === 'dashboard' }, defaultScope)
  }
  return out
}

export function buildFullActionPermissions(): Record<CrmModuleId, ModuleCrudPermission> {
  const base = buildEmptyActionPermissions('all_records')
  for (const k of Object.keys(base) as CrmModuleId[]) {
    base[k] = makeModulePerm(
      {
        view: true,
        create: true,
        edit: true,
        delete: true,
        assign: true,
        approve: true,
        export: true,
        export_share: true,
        manage: true,
        reply: true,
      },
      'all_records'
    )
  }
  return base
}

export function deriveModuleAccessBooleanMap(
  actionPerms: EmployeeActionPermissionsMap
): Record<string, boolean> {
  const result: Record<string, boolean> = {}
  for (const entry of CRM_MODULE_REGISTRY) {
    const enabled = Boolean(actionPerms[entry.id]?.view)
    result[entry.id] = enabled
  }
  // Keep legacy key `projects` synchronized with `work_orders`
  result.projects = Boolean(result.work_orders)
  result.gallery = Boolean(result.wedding_films || result.post_production)
  return result
}

function createTemplate(
  id: PermissionTemplateId,
  name: string,
  description: string,
  defaultScope: DataVisibilityScope,
  overrides: Partial<Record<CrmModuleId, Partial<ModuleCrudPermission>>>
): PermissionTemplateDefinition {
  const action_permissions = buildEmptyActionPermissions(defaultScope)
  for (const [modId, cfg] of Object.entries(overrides) as Array<
    [CrmModuleId, Partial<ModuleCrudPermission>]
  >) {
    action_permissions[modId] = makeModulePerm(cfg, cfg?.data_scope || defaultScope)
  }
  const module_access = deriveModuleAccessBooleanMap(action_permissions)
  return {
    id,
    name,
    description,
    workspace_type: 'crm_operations',
    default_data_scope: defaultScope,
    module_access,
    action_permissions,
  }
}

export const PERMISSION_TEMPLATES: Record<PermissionTemplateId, PermissionTemplateDefinition> = {
  sales_executive: createTemplate(
    'sales_executive',
    'Sales Executive',
    'Inbound enquiries, Instagram DM replies, quotations, and work order handoff. Restricted from Finance, Post Production, Team, and Settings.',
    'own_records',
    {
      dashboard: { view: true },
      inbox: { view: true, reply: true, create: true, data_scope: 'own_records' },
      enquiries: { view: true, create: true, edit: true, data_scope: 'own_records' },
      work_orders: { view: true, create: true, edit: true, data_scope: 'own_records' },
      direct_sales: { view: true, create: true, edit: true, data_scope: 'own_records' },
      client_requests: { view: true, reply: true, data_scope: 'assigned_records' },
      post_production: { view: false },
      finances: { view: false },
      team: { view: false },
      settings: { view: false },
    }
  ),
  client_coordinator: createTemplate(
    'client_coordinator',
    'Client Coordinator',
    'Coordinates client onboarding, schedules, work order updates, customer portal links, and client requests.',
    'assigned_records',
    {
      dashboard: { view: true },
      inbox: { view: true, reply: true, assign: true, data_scope: 'assigned_records' },
      enquiries: { view: true, edit: true, data_scope: 'assigned_records' },
      work_orders: { view: true, edit: true, assign: true, data_scope: 'assigned_records' },
      client_requests: {
        view: true,
        reply: true,
        create: true,
        edit: true,
        assign: true,
        approve: true,
        data_scope: 'all_records',
      },
      portal_management: { view: true, create: true, edit: true, data_scope: 'assigned_records' },
      post_production: { view: true, data_scope: 'assigned_records' },
      finances: { view: false },
      team: { view: false },
      settings: { view: false },
    }
  ),
  operations_manager: createTemplate(
    'operations_manager',
    'Operations Manager',
    'Full studio workflow management across enquiries, work orders, crew scheduling, post-production, data, and client requests.',
    'all_records',
    {
      dashboard: { view: true, export: true },
      inbox: { view: true, reply: true, create: true, assign: true, manage: true },
      enquiries: { view: true, create: true, edit: true, assign: true, approve: true, export: true },
      work_orders: {
        view: true,
        create: true,
        edit: true,
        assign: true,
        approve: true,
        export: true,
        manage: true,
      },
      post_production: {
        view: true,
        create: true,
        edit: true,
        assign: true,
        approve: true,
        export: true,
      },
      data: { view: true, create: true, edit: true, assign: true, manage: true },
      direct_sales: { view: true, create: true, edit: true, approve: true, export: true },
      team: { view: true, create: true, edit: true, assign: true, approve: true, manage: true },
      client_requests: {
        view: true,
        reply: true,
        create: true,
        edit: true,
        assign: true,
        approve: true,
      },
      wedding_films: { view: true, create: true, edit: true, approve: true, export: true },
      trufocus_ai: { view: true, create: true, export: true },
      reports: { view: true, export: true },
      portal_management: { view: true, create: true, edit: true, approve: true, manage: true },
      finances: { view: false },
      settings: { view: false },
    }
  ),
  accountant: createTemplate(
    'accountant',
    'Accountant',
    'Manages invoices, receipts, direct sales billing, vendor payouts, ledger, and financial reports without Team or Settings access.',
    'all_records',
    {
      dashboard: { view: true, export: true },
      work_orders: { view: true, export: true, data_scope: 'all_records' },
      direct_sales: {
        view: true,
        create: true,
        edit: true,
        approve: true,
        export: true,
        data_scope: 'all_records',
      },
      finances: {
        view: true,
        create: true,
        edit: true,
        approve: true,
        export: true,
        manage: true,
        data_scope: 'all_records',
      },
      reports: { view: true, export: true, manage: true, data_scope: 'all_records' },
      enquiries: { view: false },
      post_production: { view: false },
      team: { view: false },
      settings: { view: false },
    }
  ),
  production_manager: createTemplate(
    'production_manager',
    'Production Manager',
    'Oversees shoot assignments, post-production queues, RAW data drives, wedding films, and crew coordination.',
    'department_records',
    {
      dashboard: { view: true },
      work_orders: { view: true, edit: true, assign: true, data_scope: 'all_records' },
      post_production: {
        view: true,
        create: true,
        edit: true,
        assign: true,
        approve: true,
        export: true,
        data_scope: 'all_records',
      },
      data: {
        view: true,
        create: true,
        edit: true,
        assign: true,
        manage: true,
        data_scope: 'all_records',
      },
      team: { view: true, assign: true, data_scope: 'department_records' },
      wedding_films: {
        view: true,
        create: true,
        edit: true,
        approve: true,
        export: true,
        data_scope: 'all_records',
      },
      client_requests: { view: true, reply: true, edit: true, data_scope: 'assigned_records' },
      finances: { view: false },
      settings: { view: false },
    }
  ),
  custom_employee: createTemplate(
    'custom_employee',
    'Custom Employee',
    'Start with minimal Dashboard access and toggle exact modules, actions, and record visibility scopes manually.',
    'assigned_records',
    {
      dashboard: { view: true },
    }
  ),
}

export function getPermissionTemplate(templateId: PermissionTemplateId): PermissionTemplateDefinition {
  return PERMISSION_TEMPLATES[templateId] || PERMISSION_TEMPLATES.custom_employee
}

const PRODUCTION_CREW_ROLES = new Set([
  'photographer',
  'traditional_photographer',
  'candid_photographer',
  'assistant_photographer',
  'videographer',
  'traditional_videographer',
  'candid_videographer',
  'cinematographer',
  'mobile_cinematographer',
  'drone_operator',
  'drone_shooter',
  'drone_pilot',
  'bts_shooter',
  'lighting_technician',
  'led_display',
  'spot_mixing',
  'photo_editor',
  'image_editor',
  'video_editor',
  'cinematic_video_editor',
  'same_day_video_editor',
  'editor',
  'album_designer',
  'data_operator',
  'data_manager',
])

export function inferWorkspaceTypeForEmployee(accountOrRole: any): EmployeeWorkspaceType {
  if (!accountOrRole) return 'production_crew'
  if (typeof accountOrRole === 'object') {
    if (
      accountOrRole.workspace_type === 'crm_operations' ||
      accountOrRole.workspace_type === 'production_crew'
    ) {
      return accountOrRole.workspace_type
    }
    if (accountOrRole.login_method === 'crew_portal') {
      return 'production_crew'
    }
    const roleStr = String(
      accountOrRole.workspace_role || accountOrRole.role_id || accountOrRole.role || ''
    ).toLowerCase()
    if (
      roleStr === 'owner' ||
      roleStr === 'administrator' ||
      roleStr === 'admin' ||
      roleStr === 'manager' ||
      roleStr === 'operations_manager' ||
      roleStr === 'sales_executive' ||
      roleStr === 'sales' ||
      roleStr === 'client_manager' ||
      roleStr === 'client_coordinator' ||
      roleStr === 'finance' ||
      roleStr === 'accounts'
    ) {
      return 'crm_operations'
    }
    if (PRODUCTION_CREW_ROLES.has(roleStr)) {
      return 'production_crew'
    }
    return accountOrRole.login_enabled ? 'crm_operations' : 'production_crew'
  }
  const str = String(accountOrRole).toLowerCase()
  return PRODUCTION_CREW_ROLES.has(str) ? 'production_crew' : 'crm_operations'
}

export function getActiveSessionUser(): any | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem('trufocus_active_crm_session_v1')
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null

    // Merge with latest cached user account in localStorage if available so permission edits take effect immediately
    try {
      const accountsRaw = localStorage.getItem('trufocus_crm_user_accounts_v1')
      if (accountsRaw) {
        const list = JSON.parse(accountsRaw)
        if (Array.isArray(list)) {
          const match = list.find(
            (a) =>
              (parsed.id && a.id === parsed.id) ||
              (parsed.email &&
                a.email &&
                a.email.toLowerCase() === String(parsed.email).toLowerCase())
          )
          if (match) {
            return {
              ...parsed,
              workspace_role: match.workspace_role || parsed.workspace_role,
              workspace_type: match.workspace_type || parsed.workspace_type,
              module_access: match.module_access || parsed.module_access,
              action_permissions: match.action_permissions || parsed.action_permissions,
              data_visibility_scope: match.data_visibility_scope || parsed.data_visibility_scope,
              module_data_scopes: match.module_data_scopes || parsed.module_data_scopes,
              account_status: match.account_status || parsed.account_status,
              login_enabled: match.login_enabled ?? parsed.login_enabled,
            }
          }
        }
      }
    } catch {}

    return parsed
  } catch {
    return null
  }
}

export function isOwnerOrAdminUser(user?: any): boolean {
  const u = user || getActiveSessionUser()
  if (!u) return false
  const email = String(u.email || '').toLowerCase()
  const wsRole = String(u.workspace_role || u.role_id || u.role || u.system_role || '').toLowerCase()
  return (
    email === 'owner@trufocusphotos.com' ||
    email === 'owner.admin@trufocusphotos.com' ||
    wsRole === 'owner' ||
    wsRole === 'administrator' ||
    wsRole === 'admin'
  )
}

export function loadAllRoleConfigs() {
  return _loadAllRoleConfigs()
}

export function saveAllRoleConfigs(configs: Parameters<typeof _saveAllRoleConfigs>[0]) {
  return _saveAllRoleConfigs(configs)
}

export function getActiveRoleId() {
  const sessionUser = getActiveSessionUser()
  if (sessionUser) {
    const userRole = sessionUser.workspace_role || sessionUser.role_id || sessionUser.role
    if (userRole) return String(userRole).toLowerCase()
  }
  return _getActiveRoleId()
}

export function setActiveRoleId(roleId: string) {
  return _setActiveRoleId(roleId)
}

export function getRolePermissionConfig(roleId: string) {
  return _getRolePermissionConfig(roleId)
}

export function getModulePermissions(moduleId: CrmModuleId, roleId?: string): ModuleCrudPermission {
  const sessionUser = !roleId ? getActiveSessionUser() : null
  if (sessionUser && isOwnerOrAdminUser(sessionUser)) {
    return makeModulePerm(
      {
        view: true,
        create: true,
        edit: true,
        delete: true,
        assign: true,
        approve: true,
        export: true,
        export_share: true,
        manage: true,
        reply: true,
      },
      'all_records'
    )
  }

  if (sessionUser) {
    // 1. Check explicit per-employee action_permissions first
    if (sessionUser.action_permissions && sessionUser.action_permissions[moduleId]) {
      const p = sessionUser.action_permissions[moduleId]
      const moduleEnabled =
        sessionUser.module_access && typeof sessionUser.module_access[moduleId] === 'boolean'
          ? sessionUser.module_access[moduleId]
          : Boolean(p.view)
      if (!moduleEnabled) {
        return makeModulePerm({ view: false }, sessionUser.data_visibility_scope || 'own_records')
      }
      return makeModulePerm(p, p.data_scope || sessionUser.data_visibility_scope || 'assigned_records')
    }

    // 2. Check explicit per-employee module_access boolean map
    if (sessionUser.module_access && typeof sessionUser.module_access === 'object') {
      const modBool =
        typeof sessionUser.module_access[moduleId] === 'boolean'
          ? sessionUser.module_access[moduleId]
          : moduleId === 'work_orders' && typeof sessionUser.module_access.projects === 'boolean'
          ? sessionUser.module_access.projects
          : undefined

      if (modBool === false) {
        return makeModulePerm({ view: false }, sessionUser.data_visibility_scope || 'own_records')
      }
      if (modBool === true) {
        const baseRolePerm = _getModulePermissions(
          moduleId,
          sessionUser.workspace_role || sessionUser.role_id
        )
        return makeModulePerm(
          {
            ...baseRolePerm,
            view: true,
          },
          sessionUser.data_visibility_scope || 'assigned_records'
        )
      }
    }
  }

  return _getModulePermissions(moduleId, roleId || getActiveRoleId())
}

export function canAccessModule(moduleId: CrmModuleId, roleIdOrUser?: string | any): boolean {
  const userObj =
    roleIdOrUser && typeof roleIdOrUser === 'object' ? roleIdOrUser : getActiveSessionUser()
  const explicitRoleId = typeof roleIdOrUser === 'string' ? roleIdOrUser : undefined

  if (explicitRoleId === 'owner' || (userObj && isOwnerOrAdminUser(userObj))) {
    return true
  }

  if (userObj && !explicitRoleId) {
    if (userObj.account_status === 'inactive' || userObj.login_enabled === false) {
      return false
    }
    if (userObj.action_permissions && userObj.action_permissions[moduleId]) {
      if (
        userObj.module_access &&
        typeof userObj.module_access[moduleId] === 'boolean' &&
        !userObj.module_access[moduleId]
      ) {
        return false
      }
      return Boolean(userObj.action_permissions[moduleId].view)
    }
    if (userObj.module_access && typeof userObj.module_access === 'object') {
      if (typeof userObj.module_access[moduleId] === 'boolean') {
        return userObj.module_access[moduleId]
      }
      if (moduleId === 'work_orders' && typeof userObj.module_access.projects === 'boolean') {
        return userObj.module_access.projects
      }
    }
  }

  return Boolean(getModulePermissions(moduleId, explicitRoleId).view)
}

export function hasPermission(
  moduleId: CrmModuleId,
  action: PermissionActionKey = 'view',
  roleIdOrUser?: string | any
): boolean {
  const userObj =
    roleIdOrUser && typeof roleIdOrUser === 'object' ? roleIdOrUser : getActiveSessionUser()
  const explicitRoleId = typeof roleIdOrUser === 'string' ? roleIdOrUser : undefined

  if (explicitRoleId === 'owner' || (userObj && isOwnerOrAdminUser(userObj))) {
    return true
  }

  if (!canAccessModule(moduleId, roleIdOrUser)) {
    return false
  }

  if (userObj && !explicitRoleId && userObj.action_permissions?.[moduleId]) {
    const perm = userObj.action_permissions[moduleId]!
    switch (action) {
      case 'view':
        return Boolean(perm.view)
      case 'create':
        return Boolean(perm.create)
      case 'edit':
        return Boolean(perm.edit)
      case 'delete':
        return Boolean(perm.delete)
      case 'assign':
        return Boolean(perm.assign)
      case 'approve':
        return Boolean(perm.approve)
      case 'export':
      case 'export_share':
        return Boolean(perm.export ?? perm.export_share)
      case 'manage':
        return Boolean(perm.manage)
      case 'reply':
        return Boolean(perm.reply ?? perm.edit ?? perm.create)
      default:
        return Boolean(perm.view)
    }
  }

  const perm = getModulePermissions(moduleId, explicitRoleId)
  if (!perm || !perm.view) return false

  switch (action) {
    case 'create':
      return Boolean(perm.create)
    case 'edit':
    case 'reply':
      return Boolean(perm.edit)
    case 'delete':
      return Boolean(perm.delete)
    case 'assign':
      return Boolean(perm.assign ?? perm.edit)
    case 'approve':
      return Boolean(perm.approve)
    case 'export':
    case 'export_share':
      return Boolean(perm.export_share ?? perm.export)
    case 'manage':
      return Boolean(perm.manage ?? perm.approve)
    default:
      return Boolean(perm.view)
  }
}

export function getEmployeeDataScope(moduleId: CrmModuleId, user?: any): DataVisibilityScope {
  const u = user || getActiveSessionUser()
  if (!u || isOwnerOrAdminUser(u)) return 'all_records'
  if (u.module_data_scopes?.[moduleId]) return u.module_data_scopes[moduleId]
  if (u.action_permissions?.[moduleId]?.data_scope) {
    return u.action_permissions[moduleId].data_scope
  }
  if (u.data_visibility_scope) return u.data_visibility_scope
  return 'all_records'
}

export function filterRecordsByDataScope<T extends Record<string, any>>(
  records: T[],
  moduleId: CrmModuleId,
  user?: any
): T[] {
  const u = user || getActiveSessionUser()
  if (!u || isOwnerOrAdminUser(u)) return records
  if (!canAccessModule(moduleId, u)) return []

  const scope = getEmployeeDataScope(moduleId, u)
  if (scope === 'all_records') return records

  const userId = String(u.id || '').toLowerCase()
  const empId = String(u.employee_id || '').toLowerCase()
  const userEmail = String(u.email || '').toLowerCase()
  const userName = String(u.full_name || u.employee_name || '').toLowerCase()
  const userDept = String(u.department || '').toLowerCase()

  return records.filter((rec) => {
    if (!rec || typeof rec !== 'object') return false

    const createdBy = String(
      rec.created_by || rec.createdBy || rec.owner_id || rec.sales_person || ''
    ).toLowerCase()
    const assignedTo = String(
      rec.assigned_to || rec.assignedTo || rec.coordinator || rec.assigned_staff_id || ''
    ).toLowerCase()
    const recDept = String(rec.department || '').toLowerCase()

    const matchesOwn =
      (userId && createdBy.includes(userId)) ||
      (empId && createdBy.includes(empId)) ||
      (userEmail && createdBy.includes(userEmail)) ||
      (userName && createdBy.includes(userName))

    let matchesAssigned =
      matchesOwn ||
      (userId && assignedTo.includes(userId)) ||
      (empId && assignedTo.includes(empId)) ||
      (userEmail && assignedTo.includes(userEmail)) ||
      (userName && assignedTo.includes(userName))

    if (!matchesAssigned && Array.isArray(rec.events)) {
      for (const ev of rec.events) {
        if (Array.isArray(ev?.services)) {
          for (const srv of ev.services) {
            if (Array.isArray(srv?.assigned_team)) {
              for (const member of srv.assigned_team) {
                const mStr = JSON.stringify(member || '').toLowerCase()
                if (
                  (userId && mStr.includes(userId)) ||
                  (empId && mStr.includes(empId)) ||
                  (userEmail && mStr.includes(userEmail)) ||
                  (userName && mStr.includes(userName))
                ) {
                  matchesAssigned = true
                  break
                }
              }
            }
          }
        }
      }
    }

    if (scope === 'own_records') {
      return matchesOwn || matchesAssigned
    }
    if (scope === 'assigned_records') {
      return matchesAssigned
    }
    if (scope === 'department_records') {
      return matchesAssigned || (userDept && recDept === userDept)
    }
    return true
  })
}

export function canPerformDelete(moduleId?: CrmModuleId, roleId?: string) {
  const u = getActiveSessionUser()
  if (u && isOwnerOrAdminUser(u)) return true
  if (moduleId) {
    return hasPermission(moduleId, 'delete', roleId || u)
  }
  const activeRole = (roleId || getActiveRoleId() || '').toLowerCase()
  return activeRole === 'owner' || activeRole === 'administrator' || activeRole === 'admin'
}

export function canUserPerformDelete(moduleId?: CrmModuleId, roleId?: string) {
  return canPerformDelete(moduleId, roleId)
}

export function loadUserAssignments() {
  return _loadUserAssignments()
}

export function saveUserAssignments(members: Parameters<typeof _saveUserAssignments>[0]) {
  return _saveUserAssignments(members)
}

export function loadPermissionAuditLogs() {
  return _loadAuditLogs()
}

export function logPermissionAction(
  action: string,
  actor: string,
  targetRole: string,
  details: string,
  extra?: Parameters<typeof _logPermissionAction>[4]
) {
  return _logPermissionAction(action, actor, targetRole, details, extra)
}

export function createCustomRole(
  roleName: string,
  description: string,
  productionStage: Parameters<typeof _createCustomRole>[2] = 'management',
  customModules?: Parameters<typeof _createCustomRole>[3],
  createdBy = 'Admin'
) {
  return _createCustomRole(roleName, description, productionStage, customModules, createdBy)
}

export function duplicateRole(roleId: string, newRoleName: string, actor = 'Admin') {
  return _duplicateRole(roleId, newRoleName, actor)
}

export function deleteRole(roleId: string, actor = 'Admin') {
  return _deleteRole(roleId, actor)
}

export function renameRole(roleId: string, newName: string, actor = 'Admin') {
  return _renameRole(roleId, newName, actor)
}

export function resetRoleToDefaults(roleId: string, actor = 'Admin') {
  return _resetRoleToDefaults(roleId, actor)
}

/**
 * Non-destructive migration helper that maps existing employee accounts to the
 * 3-layer Workspace Type + Module Access + Action Permissions + Data Scope model
 * while preserving 100% of existing access and work role assignments.
 */
export function migrateEmployeeAccountPermissions<T extends Record<string, any>>(account: T): T {
  if (!account || typeof account !== 'object') return account
  const wsType = inferWorkspaceTypeForEmployee(account)
  const roleStr = String(account.workspace_role || account.role_id || 'photographer').toLowerCase()

  if (roleStr === 'owner' || account.email === 'owner@trufocusphotos.com') {
    const fullActions = buildFullActionPermissions()
    return {
      ...account,
      workspace_type: 'crm_operations',
      data_visibility_scope: 'all_records',
      action_permissions: account.action_permissions || fullActions,
      module_access: {
        ...deriveModuleAccessBooleanMap(fullActions),
        ...(account.module_access || {}),
        dashboard: true,
        team: true,
        settings: true,
        finances: true,
      },
    }
  }

  if (account.action_permissions && account.workspace_type && account.data_visibility_scope) {
    return account
  }

  const defaultScope: DataVisibilityScope =
    roleStr === 'administrator' || roleStr === 'manager' || roleStr === 'finance'
      ? 'all_records'
      : roleStr === 'sales_executive'
      ? 'own_records'
      : 'assigned_records'

  const existingModAccess = account.module_access || {}
  const actionPerms = buildEmptyActionPermissions(defaultScope)

  for (const mod of CRM_MODULE_REGISTRY) {
    const legacyEnabled =
      typeof existingModAccess[mod.id] === 'boolean'
        ? existingModAccess[mod.id]
        : mod.id === 'work_orders' && typeof existingModAccess.projects === 'boolean'
        ? existingModAccess.projects
        : mod.id === 'dashboard'

    const roleDefault = _getModulePermissions(mod.id, roleStr)
    actionPerms[mod.id] = makeModulePerm(
      {
        view: legacyEnabled,
        create: legacyEnabled && Boolean(roleDefault?.create ?? true),
        edit: legacyEnabled && Boolean(roleDefault?.edit ?? true),
        delete: legacyEnabled && Boolean(roleDefault?.delete ?? false),
        assign: legacyEnabled && Boolean(roleDefault?.edit ?? false),
        approve: legacyEnabled && Boolean(roleDefault?.approve ?? false),
        export: legacyEnabled && Boolean(roleDefault?.export_share ?? false),
        export_share: legacyEnabled && Boolean(roleDefault?.export_share ?? false),
        manage: legacyEnabled && (roleStr === 'manager' || roleStr === 'administrator'),
        reply: legacyEnabled,
      },
      defaultScope
    )
  }

  return {
    ...account,
    workspace_type: wsType,
    data_visibility_scope: account.data_visibility_scope || defaultScope,
    action_permissions: account.action_permissions || actionPerms,
    module_access: {
      ...deriveModuleAccessBooleanMap(actionPerms),
      ...existingModAccess,
    },
  }
}
