export type EmployeeWorkspaceType = 'production_crew' | 'crm_operations'

export type DataVisibilityScope =
  | 'own_records'
  | 'assigned_records'
  | 'department_records'
  | 'all_records'

export type PermissionTemplateId =
  | 'sales_executive'
  | 'client_coordinator'
  | 'operations_manager'
  | 'accountant'
  | 'production_manager'
  | 'custom_employee'

export type PermissionActionKey =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'assign'
  | 'approve'
  | 'export'
  | 'export_share'
  | 'manage'
  | 'reply'

export type CrmModuleId =
  | 'dashboard'
  | 'inbox'
  | 'enquiries'
  | 'work_orders'
  | 'post_production'
  | 'data'
  | 'direct_sales'
  | 'finances'
  | 'team'
  | 'client_requests'
  | 'wedding_films'
  | 'trufocus_ai'
  | 'reports'
  | 'portal_management'
  | 'settings'
  | 'gallery'
  | 'documents'
  | 'analytics'
  | 'notifications'

export type CrmRoleId =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'sales_executive'
  | 'project_coordinator'
  | 'photographer'
  | 'videographer'
  | 'photo_editor'
  | 'video_editor'
  | 'album_designer'
  | 'graphic_designer'
  | 'accounts'
  | 'marketing'
  | 'freelancer'
  | string // Support for custom role IDs

export interface ModuleCrudPermission {
  view: boolean
  create: boolean
  edit: boolean
  delete: boolean
  assign?: boolean
  approve: boolean
  export_share: boolean
  export?: boolean
  manage?: boolean
  reply?: boolean
  data_scope?: DataVisibilityScope
}

export type EmployeeActionPermissionsMap = Partial<Record<CrmModuleId, ModuleCrudPermission>>

export interface CrmModuleRegistryEntry {
  id: CrmModuleId
  label: string
  description: string
  path: string
  supportedActions: Array<'view' | 'create' | 'edit' | 'delete' | 'assign' | 'approve' | 'export' | 'manage' | 'reply'>
  supportsDataScope: boolean
}

export interface PermissionTemplateDefinition {
  id: PermissionTemplateId
  name: string
  description: string
  workspace_type: EmployeeWorkspaceType
  default_data_scope: DataVisibilityScope
  module_access: Record<string, boolean>
  action_permissions: Record<CrmModuleId, ModuleCrudPermission>
}

export interface SpecializedWorkOrderPermissions {
  can_create_work_order: boolean
  can_edit_work_order: boolean
  can_delete_work_order: boolean
  can_assign_team: boolean
  can_record_payments: boolean
  can_publish_gallery: boolean
  can_edit_contract: boolean
  can_generate_invoice: boolean
  can_generate_receipt: boolean
}

export interface SpecializedPostProductionPermissions {
  view_deliverables: boolean
  assign_editors: boolean
  change_status: boolean
  upload_gallery: boolean
  approve_deliverables: boolean
}

export interface SpecializedFinancePermissions {
  view_finance: boolean
  record_receipt: boolean
  record_payment: boolean
  generate_invoice: boolean
  generate_receipt: boolean
  export_reports: boolean
}

export interface SpecializedTeamPermissions {
  view_team: boolean
  add_team_member: boolean
  edit_team_member: boolean
  delete_team_member: boolean
  manage_attendance: boolean
  manage_payroll: boolean
}

export interface SpecializedClientRequestPermissions {
  view_requests: boolean
  reply: boolean
  assign_requests: boolean
  close_requests: boolean
}

export interface SpecializedSettingsPermissions {
  manage_services: boolean
  manage_deliverables: boolean
  manage_payment_plans: boolean
  manage_contracts: boolean
  manage_team_access: boolean
  manage_system_settings: boolean
}

export type ProductionStage = 'pre_production' | 'on_production' | 'post_production' | 'management'

export interface RolePermissionConfig {
  role_id: string
  role_name: string
  production_stage?: ProductionStage
  is_custom?: boolean
  is_default?: boolean
  description?: string
  modules: Record<CrmModuleId, ModuleCrudPermission>
  work_order_actions: SpecializedWorkOrderPermissions
  post_production_actions: SpecializedPostProductionPermissions
  finance_actions: SpecializedFinancePermissions
  team_actions: SpecializedTeamPermissions
  client_request_actions: SpecializedClientRequestPermissions
  settings_actions: SpecializedSettingsPermissions
}

export interface UserRoleAssignment {
  user_id: string
  user_name: string
  email: string
  department: string
  role_id: string
  status: 'active' | 'inactive'
}

export interface PermissionAuditLog {
  id: string
  action: string
  actor: string
  target_role: string
  target_employee_id?: string
  target_employee_name?: string
  previous_values?: Record<string, any> | null
  new_values?: Record<string, any> | null
  details: string
  created_at: string
}
