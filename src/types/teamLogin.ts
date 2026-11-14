import type {
  EmployeeWorkspaceType,
  DataVisibilityScope,
  PermissionTemplateId,
  EmployeeActionPermissionsMap,
  CrmModuleId,
} from './teamAccess'

export type AccountStatus = 'active' | 'inactive' | 'locked'

export type LoginStatusBadge = 'active' | 'never_logged_in' | 'disabled'

export type EmploymentType = 'in_house' | 'freelancer' | 'vendor' | 'intern'
export type TeamType = EmploymentType // Alias for backward compatibility

export type SystemRole = 'admin' | 'manager' | 'staff'

export type WorkspaceRole =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'photographer'
  | 'videographer'
  | 'photo_editor'
  | 'video_editor'
  | 'album_designer'
  | 'data_operator'
  | 'finance'
  | 'accountant'
  | 'sales_executive'
  | 'client_manager'

export interface ModuleAccessSettings {
  [key: string]: boolean | undefined
  dashboard: boolean
  inbox?: boolean
  enquiries: boolean
  projects: boolean
  work_orders?: boolean
  post_production: boolean
  data: boolean
  direct_sales?: boolean
  team: boolean
  finances: boolean
  client_requests: boolean
  wedding_films?: boolean
  trufocus_ai: boolean
  settings: boolean
  reports: boolean
  portal_management?: boolean
}

export interface UserAccount {
  id: string
  employee_id: string
  employee_name: string
  full_name?: string
  profile_photo?: string
  photo_url?: string
  department: string
  designation?: string
  username: string
  email: string
  email_address?: string
  mobile: string
  mobile_number?: string
  alternate_mobile?: string
  password_hash: string
  plain_temp_password?: string // Exposed temporarily when generated/reset
  role_id: string
  role_name: string
  workspace_role: WorkspaceRole
  workspace_type?: EmployeeWorkspaceType
  employment_type: EmploymentType
  employee_type?: string
  employment_status?: string
  address?: string
  payment_type?: string
  payment_status?: string
  notes?: string
  request_id?: string | null
  created_by?: string
  specializations: string[] // Skills only (does not control login permissions)
  tenant_id: string // SaaS Studio/Tenant ID for multi-studio isolation
  system_role: SystemRole
  team_type: TeamType
  job_roles: string[]
  module_access: ModuleAccessSettings
  permission_template?: PermissionTemplateId
  action_permissions?: EmployeeActionPermissionsMap
  data_visibility_scope?: DataVisibilityScope
  module_data_scopes?: Partial<Record<CrmModuleId, DataVisibilityScope>>
  auth_user_id?: string
  account_status: AccountStatus
  status?: AccountStatus
  login_enabled: boolean
  login_method?: 'invitation' | 'temporary_password' | 'crew_portal' | 'offline'
  crew_portal_enabled?: boolean
  crew_portal_pin?: string
  invitation_status?: 'invitation_sent' | 'invitation_pending' | 'invitation_failed' | 'active' | 'none'
  invitation_sent_at?: string | null
  invitation_error?: string | null
  is_active?: boolean
  last_login_at: string | null
  last_logout_at?: string | null
  last_ip_address?: string
  last_device?: string
  last_browser?: string
  failed_attempts: number
  locked_until: string | null
  force_password_change?: boolean
  created_at: string
  updated_at: string
  job_role?: string
}

export interface LoginHistoryEntry {
  id: string
  user_id: string
  username: string
  timestamp: string
  logout_timestamp?: string | null
  ip_address: string
  browser: string
  device: string
  status: 'success' | 'failed' | 'locked'
  failure_reason?: string
}

export interface LoginAuditLog {
  id: string
  action: string
  actor: string
  target_user: string
  details: string
  created_at: string
}
