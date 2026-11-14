import { useState, useEffect } from 'react'
import {
  X,
  UserCheck,
  UserX,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Phone,
  Mail,
  User,
  CreditCard,
  MapPin,
  Briefcase,
  Layers,
  Sparkles,
  Lock,
  Eye,
  EyeOff,
  Send,
  KeyRound,
  AlertCircle,
  Wand2,
  RefreshCw,
  Camera,
  Building2,
  ShieldCheck,
} from 'lucide-react'
import {
  createEmployeeInCloud,
  generateEmployeeId,
  generateEmployeeIdFromCloud,
} from '@/services/employeeService'
import {
  validatePasswordRequirements,
  generateCryptographicPassword,
} from '@/utils/passwordSecurity'
import type { WorkspaceRole, EmploymentType } from '@/types/teamLogin'
import type {
  CrmModuleId,
  DataVisibilityScope,
  EmployeeWorkspaceType,
  ModuleCrudPermission,
  PermissionTemplateId,
} from '@/types/teamAccess'
import {
  CRM_MODULE_REGISTRY,
  DATA_VISIBILITY_SCOPE_LABELS,
  PERMISSION_TEMPLATES,
  deriveModuleAccessBooleanMap,
  loadAllRoleConfigs,
} from '@/services/permissionService'
import { setEmployeeWorkRoles } from '@/services/employeeWorkRolesService'
import {
  enableStaffPortal,
  disableStaffPortal,
  resetStaffPin,
} from '@/services/crewAuthService'
import { EmployeePermissionMatrixEditor } from './EmployeePermissionMatrixEditor'
import { toast } from 'react-hot-toast'

export type EngagementType = 'in_house' | 'freelancer'
export type LoginCreationMethod = 'invitation' | 'temporary_password'
export type EmployeeStatus = 'active' | 'inactive' | 'on_leave'
export type PaymentType =
  | 'Monthly Salary'
  | 'Freelancer'
  | 'Commission Based'
  | 'Per Shoot'
  | 'Hourly'
  | 'Intern'
export type PaymentStatus = 'Active' | 'Inactive' | 'Hold' | 'Pending'
export type EmployeeType =
  | 'Team Member'
  | 'Manager'
  | 'Administrator'
  | 'Intern'
  | 'Vendor'
  | 'Freelancer'

export interface WorkspaceRoleOption {
  title: string
  key: WorkspaceRole
  department: string
}

export const WORKSPACE_ROLE_OPTIONS: WorkspaceRoleOption[] = [
  { title: 'Owner', key: 'owner', department: 'Executive' },
  { title: 'Administrator', key: 'administrator', department: 'Administration' },
  { title: 'Manager', key: 'manager', department: 'Management' },
  { title: 'Operations Manager', key: 'manager', department: 'Operations' },
  { title: 'Sales', key: 'sales_executive', department: 'Sales' },
  { title: 'Client Coordinator', key: 'client_manager', department: 'Customer Success' },
  { title: 'Traditional Photographer', key: 'photographer', department: 'Photography' },
  { title: 'Candid Photographer', key: 'photographer', department: 'Photography' },
  { title: 'Photographer', key: 'photographer', department: 'Photography' },
  { title: 'Traditional Videographer', key: 'videographer', department: 'Cinematography' },
  { title: 'Videographer', key: 'videographer', department: 'Cinematography' },
  { title: 'Cinematographer', key: 'videographer', department: 'Cinematography' },
  { title: 'Drone Pilot', key: 'videographer', department: 'Aerial' },
  { title: 'Photo Editor', key: 'photo_editor', department: 'Post Production' },
  { title: 'Image Editor', key: 'photo_editor', department: 'Post Production' },
  { title: 'Video Editor', key: 'video_editor', department: 'Post Production' },
  { title: 'Album Designer', key: 'album_designer', department: 'Post Production' },
  { title: 'Lighting Technician', key: 'data_operator', department: 'Technical' },
  { title: 'Data Manager', key: 'data_operator', department: 'Data Management' },
  { title: 'LED Display', key: 'data_operator', department: 'Technical' },
  { title: 'Spot Mixing', key: 'video_editor', department: 'Technical' },
]

export interface AddTeamMemberWizardModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
}

export function AddTeamMemberWizardModal({
  isOpen,
  onClose,
  onSaved,
}: AddTeamMemberWizardModalProps) {
  const [step, setStep] = useState<number>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Step 1: Engagement & Workspace Type
  const [engagement, setEngagement] = useState<EngagementType>('in_house')
  const [workspaceType, setWorkspaceType] = useState<EmployeeWorkspaceType>('crm_operations')

  // Step 2: Login Configuration
  const [hasLogin, setHasLogin] = useState<boolean>(true)
  const [loginMethod, setLoginMethod] = useState<LoginCreationMethod>('temporary_password')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [crewPin, setCrewPin] = useState<string>('8622')

  // Step 3: Contact
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [altPhone, setAltPhone] = useState('')

  // Step 4: Type, Workspace & Role
  const [employeeType, setEmployeeType] = useState<EmployeeType>('Team Member')
  const [status, setStatus] = useState<EmployeeStatus>('active')
  const [designation, setDesignation] = useState<string>('Sales Executive')
  const [department, setDepartment] = useState<string>('Sales')
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>('sales_executive')
  const [selectedWorkRoleIds, setSelectedWorkRoleIds] = useState<Set<string>>(
    new Set(['sales_executive'])
  )
  const [workRoleSearch, setWorkRoleSearch] = useState('')

  // Step 5 & 6: Details & Module Access Permissions
  const [address, setAddress] = useState('')
  const [paymentType, setPaymentType] = useState<PaymentType>('Monthly Salary')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Active')
  const [notes, setNotes] = useState('')

  // CRM Operations Staff Permission Configuration
  const [permissionTemplate, setPermissionTemplate] =
    useState<PermissionTemplateId>('sales_executive')
  const [dataVisibilityScope, setDataVisibilityScope] =
    useState<DataVisibilityScope>('own_records')
  const [actionPermissions, setActionPermissions] = useState<
    Record<CrmModuleId, ModuleCrudPermission>
  >(() => ({ ...PERMISSION_TEMPLATES.sales_executive.action_permissions }))

  const [submitError, setSubmitError] = useState<{ message: string; traceId: string } | null>(null)
  const [submissionRequestId, setSubmissionRequestId] = useState<string>('')

  // Auto set defaults on open
  useEffect(() => {
    if (isOpen) {
      setStep(1)
      setEngagement('in_house')
      setWorkspaceType('crm_operations')
      setHasLogin(true)
      setLoginMethod('temporary_password')
      setPassword('')
      setConfirmPassword('')
      setShowPassword(false)
      setShowConfirmPassword(false)
      setPasswordError(null)
      setCrewPin(Math.floor(1000 + Math.random() * 9000).toString())
      setFullName('')
      setPhone('')
      setEmail('')
      setAltPhone('')
      setEmployeeType('Team Member')
      setStatus('active')
      setDesignation('Sales Executive')
      setDepartment('Sales')
      setWorkspaceRole('sales_executive')
      setSelectedWorkRoleIds(new Set(['sales_executive']))
      setAddress('')
      setPaymentType('Monthly Salary')
      setPaymentStatus('Active')
      setNotes('')
      setPermissionTemplate('sales_executive')
      setDataVisibilityScope('own_records')
      setActionPermissions({ ...PERMISSION_TEMPLATES.sales_executive.action_permissions })
      setSubmitError(null)
      setSubmissionRequestId(`REQ-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleSelectWorkspaceType = (nextType: EmployeeWorkspaceType) => {
    setWorkspaceType(nextType)
    if (nextType === 'production_crew') {
      setDesignation('Photographer')
      setDepartment('Photography')
      setWorkspaceRole('photographer')
      setSelectedWorkRoleIds(new Set(['photographer']))
    } else {
      setDesignation('Sales Executive')
      setDepartment('Sales')
      setWorkspaceRole('sales_executive')
      setSelectedWorkRoleIds(new Set(['sales_executive']))
      setPermissionTemplate('sales_executive')
      setDataVisibilityScope(PERMISSION_TEMPLATES.sales_executive.default_data_scope)
      setActionPermissions({ ...PERMISSION_TEMPLATES.sales_executive.action_permissions })
    }
  }

  const pwValidation = validatePasswordRequirements(password)
  const passwordsMatch =
    password.length > 0 && confirmPassword.length > 0 && password === confirmPassword

  const handleGenerateStrongPassword = () => {
    const generated = generateCryptographicPassword(12)
    setPassword(generated)
    setConfirmPassword(generated)
    setShowPassword(true)
    setShowConfirmPassword(true)
    setPasswordError(null)
    toast.success('Generated a secure temporary password')
  }

  // Step Validation
  const validateCurrentStep = (): boolean => {
    if (step === 2 && hasLogin) {
      if (workspaceType === 'crm_operations' && loginMethod === 'temporary_password') {
        if (!password.trim()) {
          const msg = 'Temporary password is required when "Set Temporary Password" is selected.'
          setPasswordError(msg)
          toast.error(msg)
          return false
        }
        if (!pwValidation.isValid) {
          const msg = pwValidation.errorMessage || 'Please enter a stronger password.'
          setPasswordError(msg)
          toast.error(msg)
          return false
        }
        if (!confirmPassword.trim()) {
          const msg = 'Please confirm the temporary password.'
          setPasswordError(msg)
          toast.error(msg)
          return false
        }
        if (password !== confirmPassword) {
          const msg = 'Temporary password and Confirm password do not match.'
          setPasswordError(msg)
          toast.error(msg)
          return false
        }
        setPasswordError(null)
      } else if (workspaceType === 'production_crew') {
        if (!/^\d{4}$/.test(crewPin.trim())) {
          toast.error('Please enter a valid 4-digit PIN for Crew Portal login.')
          return false
        }
      }
    }

    if (step === 3) {
      if (!fullName.trim()) {
        toast.error('Full Name is required.')
        return false
      }
      if (!phone.trim()) {
        toast.error('Phone Number is required.')
        return false
      }
      if (!email.trim()) {
        toast.error('Email Address is required.')
        return false
      }
      if (!/\S+@\S+\.\S+/.test(email)) {
        toast.error('Please enter a valid email address.')
        return false
      }
    }

    if (step === 4) {
      if (!designation.trim()) {
        toast.error('Please enter or select a Designation for this employee.')
        return false
      }
    }

    if (step === 5) {
      if (!paymentType) {
        toast.error('Please select a Payment Type.')
        return false
      }
    }

    return true
  }

  const handleNext = () => {
    if (validateCurrentStep()) {
      setStep((prev) => Math.min(prev + 1, 6))
    }
  }

  const handleBack = () => {
    setStep((prev) => Math.max(prev - 1, 1))
  }

  const handleCreate = async (isRetry = false) => {
    if (isSubmitting) return

    // Final guard for temporary password mode before submitting
    if (
      hasLogin &&
      workspaceType === 'crm_operations' &&
      loginMethod === 'temporary_password'
    ) {
      if (!password.trim() || !pwValidation.isValid || password !== confirmPassword) {
        toast.error(
          'Please configure and confirm a valid temporary password in Step 2 before creating the employee.'
        )
        setStep(2)
        return
      }
    }

    const traceId = `TRC-${Date.now()}`
    setSubmitError(null)
    setIsSubmitting(true)

    try {
      const generatedEmpId = await Promise.race([
        generateEmployeeIdFromCloud(),
        new Promise<string>((resolve) => setTimeout(() => resolve(generateEmployeeId()), 1500)),
      ])
      const wsRole = workspaceRole

      const employmentType: EmploymentType =
        employeeType === 'Vendor'
          ? 'vendor'
          : engagement === 'freelancer' || employeeType === 'Freelancer'
          ? 'freelancer'
          : employeeType === 'Intern'
          ? 'intern'
          : 'in_house'

      const allRoleConfigs = loadAllRoleConfigs()
      const selectedRoleNames = Array.from(selectedWorkRoleIds).map((idOrName) => {
        const found = allRoleConfigs.find(
          (r) =>
            r.role_id.toLowerCase() === idOrName.toLowerCase() ||
            r.role_name.toLowerCase() === idOrName.toLowerCase()
        )
        return found ? found.role_name : idOrName
      })

      const isCrmWorkspace = workspaceType === 'crm_operations'
      const derivedModuleAccess = isCrmWorkspace
        ? deriveModuleAccessBooleanMap(actionPermissions)
        : {}

      const effectiveLoginRequired = isCrmWorkspace ? hasLogin : false
      const effectiveLoginMethod = isCrmWorkspace
        ? hasLogin
          ? loginMethod
          : 'offline'
        : 'offline'

      const creationPromise = createEmployeeInCloud(
        {
          employee_id: generatedEmpId,
          employee_name: fullName.trim(),
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          email_address: email.trim().toLowerCase(),
          mobile: phone.trim(),
          mobile_number: phone.trim(),
          alternate_mobile: altPhone.trim(),
          username: email.trim().toLowerCase().split('@')[0],
          workspace_type: workspaceType,
          designation: designation.trim(),
          role_id: wsRole,
          role_name: designation.trim() || wsRole.replace(/_/g, ' ').toUpperCase(),
          workspace_role: wsRole,
          department: department.trim() || 'Operations',
          employment_type: employmentType,
          team_type: employmentType,
          employee_type: employeeType,
          employment_status: status,
          specializations: selectedRoleNames,
          job_roles: selectedRoleNames,
          account_status: status === 'inactive' ? 'inactive' : 'active',
          address: address.trim(),
          payment_type: paymentType,
          payment_status: paymentStatus,
          notes: notes.trim(),
          login_enabled: isCrmWorkspace ? hasLogin : false,
          login_method: effectiveLoginMethod,
          crew_portal_enabled: workspaceType === 'production_crew' ? hasLogin : false,
          crew_portal_pin: workspaceType === 'production_crew' && hasLogin ? crewPin : undefined,
          // Never pass plain-text password in data payload; employeeService hashes options.authPassword
          password_hash: '',
          tenant_id: 'studio_main',
          system_role:
            wsRole === 'owner' || wsRole === 'administrator'
              ? 'admin'
              : wsRole === 'manager'
              ? 'manager'
              : 'staff',
          permission_template: isCrmWorkspace ? permissionTemplate : 'custom_employee',
          data_visibility_scope: isCrmWorkspace ? dataVisibilityScope : 'assigned_records',
          module_access: derivedModuleAccess as any,
          action_permissions: isCrmWorkspace ? actionPermissions : {},
        },
        'Owner',
        {
          loginRequired: effectiveLoginRequired,
          loginMethod: effectiveLoginMethod,
          authPassword:
            effectiveLoginRequired && loginMethod === 'temporary_password'
              ? password
              : undefined,
          requestId: submissionRequestId,
          allowIdempotentRetry: isRetry,
          workRoles: Array.from(selectedWorkRoleIds),
          traceId,
        }
      )

      const createdEmp = await Promise.race([
        creationPromise,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'REQUEST_TIMEOUT:Server took longer than 10 seconds to respond. Click Retry to safely complete creation.'
                )
              ),
            10000
          )
        ),
      ])

      // Clear sensitive password state from memory immediately
      setPassword('')
      setConfirmPassword('')

      const targetEmpKey = createdEmp?.id || generatedEmpId
      setEmployeeWorkRoles(targetEmpKey, Array.from(selectedWorkRoleIds))

      // Configure Production Crew Portal access if workspaceType === 'production_crew'
      if (workspaceType === 'production_crew') {
        if (hasLogin) {
          enableStaffPortal(targetEmpKey)
          resetStaffPin(targetEmpKey, crewPin.trim() || '8622')
        } else {
          disableStaffPortal(targetEmpKey)
        }
      } else {
        disableStaffPortal(targetEmpKey)
      }

      if (!hasLogin) {
        toast.success(`Team Member Created Successfully — Added ${fullName} to Team Directory!`)
      } else if (workspaceType === 'production_crew') {
        toast.success(
          `Production Crew Member Created — ${fullName} can sign in to the Crew Portal with PIN ${crewPin}!`
        )
      } else if (loginMethod === 'invitation') {
        if (createdEmp.invitation_status === 'invitation_failed' || createdEmp.invitation_error) {
          toast.error(
            `Employee created, but invitation email could not be sent: ${
              createdEmp.invitation_error || 'Email service unavailable.'
            }`
          )
        } else {
          toast.success(
            `Team Member Created Successfully — Sent password-setup invitation to ${email.trim().toLowerCase()}!`
          )
        }
      } else {
        toast.success(
          `CRM Operations Staff Created — ${fullName} can now log in with their configured permissions!`
        )
      }

      onSaved()
      onClose()
    } catch (err: any) {
      console.error(`[CREATE_FLOW][${traceId}] Failed to create team member:`, err)
      const msg = err?.message || ''
      let displayMsg = 'Failed to create team member. Please try again.'
      if (msg.includes('EMPLOYEE_DUPLICATE_EMAIL')) {
        displayMsg = `An employee with email "${email}" already exists in the Team Directory.`
      } else if (msg.includes('EMPLOYEE_DUPLICATE_MOBILE')) {
        displayMsg = `An employee with mobile number "${phone}" already exists in the Team Directory.`
      } else if (msg.includes('EMPLOYEE_PASSWORD_WEAK')) {
        displayMsg = msg.replace('EMPLOYEE_PASSWORD_WEAK:', '')
        setStep(2)
      } else if (msg.includes('EMPLOYEE_LOGIN_PASSWORD_REQUIRED')) {
        displayMsg = 'Please enter a temporary password or select "Send Invitation" in Step 2.'
        setStep(2)
      } else if (msg.includes('AUTH_PROVISION_FAILED')) {
        displayMsg =
          msg.replace(/^AUTH_PROVISION_FAILED:[^:]*:?/, '') ||
          'Authentication account creation failed.'
      } else if (msg.includes('REQUEST_TIMEOUT:')) {
        displayMsg = msg.replace('REQUEST_TIMEOUT:', '')
      } else if (msg) {
        displayMsg = msg
      }
      setSubmitError({ message: displayMsg, traceId })
      toast.error(displayMsg)
    } finally {
      setIsSubmitting(false)
    }
  }

  const enabledCrmModules = CRM_MODULE_REGISTRY.filter((m) => actionPermissions[m.id]?.view)

  return (
    <div className="w-full min-h-screen bg-[#F8FAFC] p-4 lg:p-8 font-sans space-y-6">
      {/* Top Header Card */}
      <div className="bg-white rounded-2xl border border-[#E5E7EB] p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onClose}
              className="size-10 rounded-xl border border-gray-200 hover:bg-gray-100 flex items-center justify-center text-gray-600 transition-colors cursor-pointer"
              title="Back to Team Directory"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-[#5B3FD9] bg-[#5B3FD9]/10 px-2.5 py-1 rounded-md text-xs">
                  STEP {step} OF 6
                </span>
                <h1 className="ui-page-title text-[32px] font-extrabold text-[#111827]">
                  Add New Team Member
                </h1>
              </div>
              <p className="ui-small-label text-[13px] text-gray-500 mt-1">
                Configure engagement, workspace type, login access, work roles, and granular permissions.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ui-button-text text-[15px] px-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 flex items-center gap-2 cursor-pointer"
          >
            <X size={16} /> Cancel & Return
          </button>
        </div>

        {/* 6-Step Indicator Progress Pills */}
        <div className="pt-3 border-t border-[#E5E7EB]">
          <div className="grid grid-cols-6 gap-2">
            {[
              { num: 1, label: 'Engagement & Workspace' },
              { num: 2, label: 'Login' },
              { num: 3, label: 'Contact' },
              { num: 4, label: 'Type, Workspace & Role' },
              { num: 5, label: 'Details & Permissions' },
              { num: 6, label: 'Access & Review' },
            ].map((s) => (
              <button
                key={s.num}
                type="button"
                disabled={s.num > step}
                onClick={() => setStep(s.num)}
                className={`py-1.5 px-1 rounded-xl text-center transition-all ${
                  step === s.num
                    ? 'bg-[#5B3FD9] text-white font-extrabold text-[11px] shadow-xs'
                    : step > s.num
                    ? 'bg-purple-100 text-[#5B3FD9] font-bold text-[10px]'
                    : 'bg-gray-100 text-gray-400 font-medium text-[10px]'
                }`}
              >
                {s.num}. {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Wizard Form Body */}
        <div className="p-6 overflow-y-auto flex-1 text-xs space-y-6">
          {/* STEP 1: ENGAGEMENT & EMPLOYEE WORKSPACE TYPE */}
          {step === 1 && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Part A: Engagement */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-base font-extrabold text-[#111827]">
                    1. How is this person engaged?
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Choose how this person works with Trufocus Studio.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => setEngagement('in_house')}
                    className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                      engagement === 'in_house'
                        ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/20 shadow-md'
                        : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="p-3 rounded-xl bg-purple-100 text-[#5B3FD9]">
                        <Briefcase size={22} />
                      </span>
                      <span
                        className={`size-5 rounded-full border flex items-center justify-center ${
                          engagement === 'in_house'
                            ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                            : 'border-gray-300'
                        }`}
                      >
                        {engagement === 'in_house' && <CheckCircle2 size={12} />}
                      </span>
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#111827]">In-house Staff</h4>
                      <p className="text-xs text-gray-500 mt-1">
                        On payroll, fixed monthly salary or retainer.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEngagement('freelancer')}
                    className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                      engagement === 'freelancer'
                        ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/20 shadow-md'
                        : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="p-3 rounded-xl bg-blue-100 text-blue-600">
                        <Layers size={22} />
                      </span>
                      <span
                        className={`size-5 rounded-full border flex items-center justify-center ${
                          engagement === 'freelancer'
                            ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                            : 'border-gray-300'
                        }`}
                      >
                        {engagement === 'freelancer' && <CheckCircle2 size={12} />}
                      </span>
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#111827]">Freelancer / Vendor</h4>
                      <p className="text-xs text-gray-500 mt-1">
                        Engaged per project, per shoot, or external vendor.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Part B: Mandatory Employee Workspace Type */}
              <div className="space-y-3 pt-4 border-t border-gray-200">
                <div>
                  <h3 className="text-base font-extrabold text-[#111827]">
                    2. Select Employee Workspace Type *
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Determines whether this employee uses the main CRM Operations login (with custom module permissions) or the Production Crew Portal.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Option A: Production Crew */}
                  <button
                    type="button"
                    onClick={() => handleSelectWorkspaceType('production_crew')}
                    className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                      workspaceType === 'production_crew'
                        ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-600/20 shadow-md'
                        : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="p-3 rounded-xl bg-blue-100 text-blue-700">
                        <Camera size={22} />
                      </span>
                      <span
                        className={`size-5 rounded-full border flex items-center justify-center ${
                          workspaceType === 'production_crew'
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-gray-300'
                        }`}
                      >
                        {workspaceType === 'production_crew' && <CheckCircle2 size={12} />}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-extrabold text-sm text-[#111827]">
                          A. Production Crew Portal
                        </h4>
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 font-bold text-[10px]">
                          /crew/login
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                        Photographers, Videographers, Cinematographers, Drone Operators, Video Editors &amp; production crew. Uses the dedicated Crew Portal without CRM Admin access.
                      </p>
                    </div>
                  </button>

                  {/* Option B: CRM Operations Staff */}
                  <button
                    type="button"
                    onClick={() => handleSelectWorkspaceType('crm_operations')}
                    className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                      workspaceType === 'crm_operations'
                        ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/20 shadow-md'
                        : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="p-3 rounded-xl bg-purple-100 text-[#5B3FD9]">
                        <Building2 size={22} />
                      </span>
                      <span
                        className={`size-5 rounded-full border flex items-center justify-center ${
                          workspaceType === 'crm_operations'
                            ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                            : 'border-gray-300'
                        }`}
                      >
                        {workspaceType === 'crm_operations' && <CheckCircle2 size={12} />}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-extrabold text-sm text-[#111827]">
                          B. CRM Operations Staff
                        </h4>
                        <span className="px-2 py-0.5 rounded bg-purple-100 text-[#5B3FD9] font-bold text-[10px]">
                          Custom CRM Access
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                        Sales Executives, Client Coordinators, Enquiry Managers, Work Order Coordinators, Accountants &amp; Operations Managers. Receives only the CRM modules permitted by the Owner.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: LOGIN CONFIGURATION (Filtered by Workspace Type) */}
          {step === 2 && (
            <div className="space-y-5 animate-in fade-in duration-150">
              <div>
                <h3 className="text-base font-extrabold text-[#111827]">
                  {workspaceType === 'crm_operations'
                    ? 'Configure CRM Operations Staff Login'
                    : 'Configure Production Crew Portal Login'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {workspaceType === 'crm_operations'
                    ? 'Enable main CRM login so this staff member can access their permitted CRM modules, or keep them as Directory Only.'
                    : 'Enable Production Crew Portal login so this crew member can view assigned shoots and tasks at /crew/login, or keep them as Directory Only.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setHasLogin(true)
                    setPasswordError(null)
                  }}
                  className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                    hasLogin
                      ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/20 shadow-md'
                      : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="p-3 rounded-xl bg-emerald-100 text-emerald-600">
                      <UserCheck size={22} />
                    </span>
                    <span
                      className={`size-5 rounded-full border flex items-center justify-center ${
                        hasLogin
                          ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                          : 'border-gray-300'
                      }`}
                    >
                      {hasLogin && <CheckCircle2 size={12} />}
                    </span>
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-[#111827]">
                      {workspaceType === 'crm_operations'
                        ? 'Enable CRM Login'
                        : 'Enable Crew Portal Login'}
                    </h4>
                    <p className="text-xs text-gray-500 mt-1">
                      {workspaceType === 'crm_operations'
                        ? 'Signs in at /login and accesses only the CRM modules and actions you allow.'
                        : 'Signs in at /crew/login using their registered phone/email and 4-digit PIN.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHasLogin(false)
                    setPassword('')
                    setConfirmPassword('')
                    setPasswordError(null)
                  }}
                  className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                    !hasLogin
                      ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/20 shadow-md'
                      : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="p-3 rounded-xl bg-amber-100 text-amber-700">
                      <UserX size={22} />
                    </span>
                    <span
                      className={`size-5 rounded-full border flex items-center justify-center ${
                        !hasLogin
                          ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                          : 'border-gray-300'
                      }`}
                    >
                      {!hasLogin && <CheckCircle2 size={12} />}
                    </span>
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-[#111827]">
                      No Login / Directory Only
                    </h4>
                    <p className="text-xs text-gray-500 mt-1">
                      Stored in Team Directory and assignable to Work Orders without any login access.
                    </p>
                  </div>
                </button>
              </div>

              {/* When Login is Enabled */}
              {hasLogin ? (
                workspaceType === 'crm_operations' ? (
                  <div className="p-5 rounded-2xl bg-gray-50/80 border border-gray-200 space-y-5">
                    <div>
                      <h4 className="text-sm font-extrabold text-gray-900">
                        Choose CRM Login Setup Method
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Select how this CRM employee&apos;s login password should be configured.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* Option 1: Send Invitation */}
                      <button
                        type="button"
                        onClick={() => {
                          setLoginMethod('invitation')
                          setPassword('')
                          setConfirmPassword('')
                          setPasswordError(null)
                        }}
                        className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                          loginMethod === 'invitation'
                            ? 'border-[#5B3FD9] bg-white ring-2 ring-[#5B3FD9]/20 shadow-xs'
                            : 'border-gray-200 bg-white/70 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="p-2.5 rounded-lg bg-blue-50 text-blue-600">
                            <Send size={18} />
                          </span>
                          <span
                            className={`size-4 rounded-full border flex items-center justify-center ${
                              loginMethod === 'invitation'
                                ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                                : 'border-gray-300'
                            }`}
                          >
                            {loginMethod === 'invitation' && <CheckCircle2 size={10} />}
                          </span>
                        </div>
                        <div>
                          <div className="font-extrabold text-xs text-gray-900">
                            Send Invitation
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                            Create the employee account and send a secure password-setup link to their registered email address.
                          </p>
                        </div>
                      </button>

                      {/* Option 2: Set Temporary Password */}
                      <button
                        type="button"
                        onClick={() => {
                          setLoginMethod('temporary_password')
                          setPasswordError(null)
                        }}
                        className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                          loginMethod === 'temporary_password'
                            ? 'border-[#5B3FD9] bg-white ring-2 ring-[#5B3FD9]/20 shadow-xs'
                            : 'border-gray-200 bg-white/70 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="p-2.5 rounded-lg bg-purple-50 text-[#5B3FD9]">
                            <KeyRound size={18} />
                          </span>
                          <span
                            className={`size-4 rounded-full border flex items-center justify-center ${
                              loginMethod === 'temporary_password'
                                ? 'border-[#5B3FD9] bg-[#5B3FD9] text-white'
                                : 'border-gray-300'
                            }`}
                          >
                            {loginMethod === 'temporary_password' && <CheckCircle2 size={10} />}
                          </span>
                        </div>
                        <div>
                          <div className="font-extrabold text-xs text-gray-900">
                            Set Temporary Password
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                            Enter and confirm a secure temporary password for the employee&apos;s initial CRM sign-in.
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* Invitation Mode Notice */}
                    {loginMethod === 'invitation' && (
                      <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start gap-2.5">
                        <Send size={15} className="text-blue-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-extrabold">Email Invitation Mode Selected</div>
                          <p className="text-[11px] text-blue-800 mt-0.5 leading-relaxed">
                            Upon completing Step 6, Trufocus CRM will create the employee&apos;s authentication account and send a secure password-setup link to the email address you enter in Step 3.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Temporary Password Mode Inputs & Validation */}
                    {loginMethod === 'temporary_password' && (
                      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-extrabold text-xs text-gray-900 flex items-center gap-1.5">
                              <Lock size={14} className="text-[#5B3FD9]" />
                              Configure Temporary Password
                            </div>
                            <p className="text-[11px] text-gray-500">
                              Stored as a cryptographic hash only; never stored in plain text or browser localStorage.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleGenerateStrongPassword}
                            className="px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B3FD9] border border-purple-200 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Wand2 size={12} /> Generate Strong Password
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {/* Temporary Password Field */}
                          <div>
                            <label className="block font-extrabold text-gray-700 mb-1">
                              Temporary Password *
                            </label>
                            <div className="relative">
                              <Lock size={15} className="absolute left-3 top-2.5 text-gray-400" />
                              <input
                                type={showPassword ? 'text' : 'password'}
                                required
                                autoComplete="new-password"
                                placeholder="Min. 8 chars (A-Z, a-z, 0-9, !@#)"
                                value={password}
                                onChange={(e) => {
                                  setPassword(e.target.value)
                                  setPasswordError(null)
                                }}
                                className="w-full h-9 pl-9 pr-9 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                title={showPassword ? 'Hide Password' : 'Show Password'}
                                className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-700 cursor-pointer"
                              >
                                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                              </button>
                            </div>
                          </div>

                          {/* Confirm Password Field */}
                          <div>
                            <label className="block font-extrabold text-gray-700 mb-1">
                              Confirm Password *
                            </label>
                            <div className="relative">
                              <Lock size={15} className="absolute left-3 top-2.5 text-gray-400" />
                              <input
                                type={showConfirmPassword ? 'text' : 'password'}
                                required
                                autoComplete="new-password"
                                placeholder="Re-enter temporary password"
                                value={confirmPassword}
                                onChange={(e) => {
                                  setConfirmPassword(e.target.value)
                                  setPasswordError(null)
                                }}
                                className={`w-full h-9 pl-9 pr-9 rounded-xl border font-bold text-gray-900 focus:outline-none ${
                                  confirmPassword.length > 0
                                    ? passwordsMatch
                                      ? 'border-emerald-400 focus:border-emerald-500'
                                      : 'border-red-400 focus:border-red-500'
                                    : 'border-gray-300 focus:border-[#5B3FD9]'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => setShowConfirmPassword((v) => !v)}
                                title={
                                  showConfirmPassword
                                    ? 'Hide Confirm Password'
                                    : 'Show Confirm Password'
                                }
                                className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-700 cursor-pointer"
                              >
                                {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Password Requirements & Match Indicator */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                          {[
                            { ok: pwValidation.minLength, label: '8+ characters' },
                            { ok: pwValidation.hasUppercase, label: 'Uppercase (A–Z)' },
                            { ok: pwValidation.hasLowercase, label: 'Lowercase (a–z)' },
                            { ok: pwValidation.hasNumber, label: 'Number (0–9)' },
                            { ok: pwValidation.hasSpecial, label: 'Special (!@#$%^&*)' },
                            { ok: passwordsMatch, label: 'Passwords match' },
                          ].map((req) => (
                            <div
                              key={req.label}
                              className={`flex items-center gap-1.5 font-semibold ${
                                req.ok ? 'text-emerald-700' : 'text-gray-400'
                              }`}
                            >
                              <CheckCircle2
                                size={13}
                                className={
                                  req.ok ? 'text-emerald-600 shrink-0' : 'text-gray-300 shrink-0'
                                }
                              />
                              <span>{req.label}</span>
                            </div>
                          ))}
                        </div>

                        {passwordError && (
                          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                            <AlertCircle size={15} className="text-red-600 shrink-0" />
                            <span>{passwordError}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Production Crew Portal PIN Configuration */
                  <div className="p-5 rounded-2xl bg-blue-50/50 border border-blue-200 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-extrabold text-blue-950 flex items-center gap-1.5">
                          <Camera size={16} className="text-blue-600" />
                          Production Crew Portal 4-Digit Access PIN
                        </h4>
                        <p className="text-xs text-blue-700 mt-0.5">
                          Production Crew members sign in at <code>/crew/login</code> using their mobile/email and 4-digit PIN. They cannot access CRM Admin modules.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCrewPin(Math.floor(1000 + Math.random() * 9000).toString())
                        }
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw size={12} /> Regenerate 4-Digit PIN
                      </button>
                    </div>

                    <div className="max-w-xs">
                      <label className="block font-extrabold text-blue-900 mb-1">
                        4-Digit Crew Portal PIN *
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        value={crewPin}
                        onChange={(e) => setCrewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className="w-full h-10 px-3 rounded-xl border border-blue-300 bg-white font-mono text-base font-extrabold tracking-widest text-blue-950 focus:outline-none focus:border-blue-600"
                        placeholder="8622"
                      />
                    </div>
                  </div>
                )
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                  <Sparkles size={16} className="text-amber-600 shrink-0" />
                  <span>
                    <strong>Directory Only Mode:</strong> No login credentials are required. The employee will be saved in the Team Directory and can be assigned to Work Orders.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: CONTACT */}
          {step === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <h3 className="text-base font-extrabold text-[#111827]">
                  Their Contact Details
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Enter full name, phone number, and primary email address.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">Full Name *</label>
                  <div className="relative">
                    <User size={15} className="absolute left-3 top-2.5 text-gray-400" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Rahul Sharma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">Phone Number *</label>
                  <div className="relative">
                    <Phone size={15} className="absolute left-3 top-2.5 text-gray-400" />
                    <input
                      type="text"
                      required
                      placeholder="+91 98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">Email Address *</label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3 top-2.5 text-gray-400" />
                    <input
                      type="email"
                      required
                      placeholder="rahul@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Alternate Phone (Optional)
                  </label>
                  <div className="relative">
                    <Phone size={15} className="absolute left-3 top-2.5 text-gray-400" />
                    <input
                      type="text"
                      placeholder="+91 98765 00000"
                      value={altPhone}
                      onChange={(e) => setAltPhone(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-300 font-medium text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: TYPE, WORKSPACE & ROLE */}
          {step === 4 && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h3 className="text-base font-extrabold text-[#111827]">
                  Type, Workspace &amp; Role
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Configure employee classification, designation, department, and assignable work roles.
                </p>
              </div>

              {/* Section 1: Employee Type & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block font-extrabold text-gray-800 uppercase text-[11px] tracking-wider">
                    1. Employee Type
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        'Team Member',
                        'Manager',
                        'Administrator',
                        'Intern',
                        'Vendor',
                        'Freelancer',
                      ] as EmployeeType[]
                    ).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setEmployeeType(t)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          employeeType === t
                            ? 'bg-[#5B3FD9] text-white shadow-xs'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block font-extrabold text-gray-800 uppercase text-[11px] tracking-wider">
                    2. Employee Status
                  </label>
                  <div className="flex gap-2">
                    {[
                      { key: 'active', label: 'Active', color: 'bg-emerald-600 text-white' },
                      { key: 'inactive', label: 'Inactive', color: 'bg-gray-600 text-white' },
                      { key: 'on_leave', label: 'On Leave', color: 'bg-amber-600 text-white' },
                    ].map((st) => (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => setStatus(st.key as EmployeeStatus)}
                        className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          status === st.key
                            ? st.color + ' shadow-xs'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Section 2: Workspace Type & Designation */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-gray-100">
                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">
                    Workspace Type
                  </label>
                  <select
                    value={workspaceType}
                    onChange={(e) =>
                      handleSelectWorkspaceType(e.target.value as EmployeeWorkspaceType)
                    }
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  >
                    <option value="crm_operations">CRM Operations Staff</option>
                    <option value="production_crew">Production Crew Portal</option>
                  </select>
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">
                    Designation / Job Title *
                  </label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder={
                      workspaceType === 'crm_operations'
                        ? 'e.g. Sales Executive, Client Coordinator, Accountant'
                        : 'e.g. Candid Photographer, Cinematographer, Video Editor'
                    }
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">Department</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  >
                    <option value="Sales">Sales &amp; Enquiries</option>
                    <option value="Customer Success">Client Coordination</option>
                    <option value="Operations">Operations &amp; Work Orders</option>
                    <option value="Finance">Finance &amp; Accounts</option>
                    <option value="Photography">Photography</option>
                    <option value="Cinematography">Cinematography</option>
                    <option value="Post Production">Post Production &amp; Editing</option>
                    <option value="Data Management">Data Management</option>
                    <option value="Management">Management</option>
                  </select>
                </div>
              </div>

              {/* Quick Designation Presets based on Workspace Type */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-extrabold text-gray-400 uppercase tracking-wider">
                  Quick Designation Presets (
                  {workspaceType === 'crm_operations' ? 'CRM Operations Staff' : 'Production Crew'})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(workspaceType === 'crm_operations'
                    ? [
                        { label: 'Sales Executive', dept: 'Sales', role: 'sales_executive' as WorkspaceRole, tpl: 'sales_executive' as PermissionTemplateId },
                        { label: 'Client Coordinator', dept: 'Customer Success', role: 'client_manager' as WorkspaceRole, tpl: 'client_coordinator' as PermissionTemplateId },
                        { label: 'Enquiry Manager', dept: 'Sales', role: 'sales_executive' as WorkspaceRole, tpl: 'sales_executive' as PermissionTemplateId },
                        { label: 'Work Order Coordinator', dept: 'Operations', role: 'manager' as WorkspaceRole, tpl: 'production_manager' as PermissionTemplateId },
                        { label: 'Accountant', dept: 'Finance', role: 'accountant' as WorkspaceRole, tpl: 'accountant' as PermissionTemplateId },
                        { label: 'Operations Manager', dept: 'Operations', role: 'manager' as WorkspaceRole, tpl: 'operations_manager' as PermissionTemplateId },
                      ]
                    : [
                        { label: 'Photographer', dept: 'Photography', role: 'photographer' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                        { label: 'Videographer', dept: 'Cinematography', role: 'videographer' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                        { label: 'Cinematographer', dept: 'Cinematography', role: 'videographer' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                        { label: 'Drone Operator', dept: 'Cinematography', role: 'videographer' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                        { label: 'Video Editor', dept: 'Post Production', role: 'video_editor' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                        { label: 'Photo Editor', dept: 'Post Production', role: 'photo_editor' as WorkspaceRole, tpl: 'custom_employee' as PermissionTemplateId },
                      ]
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setDesignation(preset.label)
                        setDepartment(preset.dept)
                        setWorkspaceRole(preset.role)
                        if (workspaceType === 'crm_operations' && PERMISSION_TEMPLATES[preset.tpl]) {
                          setPermissionTemplate(preset.tpl)
                          setDataVisibilityScope(PERMISSION_TEMPLATES[preset.tpl].default_data_scope)
                          setActionPermissions({
                            ...PERMISSION_TEMPLATES[preset.tpl].action_permissions,
                          })
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                        designation === preset.label
                          ? 'bg-purple-50 text-[#5B3FD9] border-[#5B3FD9]'
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 4: Multi Work Roles */}
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <label className="block font-extrabold text-gray-800 uppercase text-[11px] tracking-wider">
                    3. Existing Work Roles (Production &amp; Operational Capabilities — Multi Select)
                  </label>
                  <span className="text-[11px] font-bold text-[#5B3FD9]">
                    {selectedWorkRoleIds.size} Selected
                  </span>
                </div>

                <div className="relative">
                  <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search Work Roles..."
                    value={workRoleSearch}
                    onChange={(e) => setWorkRoleSearch(e.target.value)}
                    className="w-full h-8 pl-9 pr-3 rounded-xl border border-gray-300 text-xs font-medium focus:outline-none focus:border-[#5B3FD9]"
                  />
                </div>

                <div className="space-y-3 max-h-56 overflow-y-auto p-2.5 bg-gray-50 rounded-2xl border border-gray-200">
                  {(
                    [
                      { stage: 'pre_production', title: 'Pre-Production' },
                      { stage: 'on_production', title: 'On-Production' },
                      { stage: 'post_production', title: 'Post-Production' },
                      { stage: 'management', title: 'Management' },
                    ] as const
                  ).map(({ stage, title }) => {
                    const stageRoles = loadAllRoleConfigs()
                      .filter((r) => (r.production_stage || 'management') === stage)
                      .filter(
                        (r) =>
                          !workRoleSearch ||
                          r.role_name.toLowerCase().includes(workRoleSearch.toLowerCase())
                      )

                    if (stageRoles.length === 0) return null

                    return (
                      <div key={stage} className="space-y-1.5">
                        <span className="text-[10px] font-extrabold text-gray-500 uppercase tracking-wider block">
                          {title}
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {stageRoles.map((r) => {
                            const isChecked = selectedWorkRoleIds.has(r.role_id)
                            const toggleRole = () => {
                              const next = new Set(selectedWorkRoleIds)
                              if (next.has(r.role_id)) {
                                next.delete(r.role_id)
                              } else {
                                next.add(r.role_id)
                              }
                              setSelectedWorkRoleIds(next)
                            }

                            return (
                              <button
                                key={r.role_id}
                                type="button"
                                onClick={toggleRole}
                                className={`p-2 rounded-xl text-left border transition-all cursor-pointer flex items-center justify-between ${
                                  isChecked
                                    ? 'border-[#5B3FD9] bg-purple-50 text-[#5B3FD9] font-extrabold shadow-2xs'
                                    : 'border-gray-200 bg-white text-gray-800 font-bold hover:bg-gray-100/60'
                                }`}
                              >
                                <span className="text-xs truncate pr-1">{r.role_name}</span>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {}}
                                  className="size-3.5 text-[#5B3FD9] rounded border-gray-300 pointer-events-none"
                                />
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: DETAILS & MODULE ACCESS PERMISSIONS */}
          {step === 5 && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h3 className="text-base font-extrabold text-[#111827]">
                  Compensation Details &amp; Module Access
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Configure address, compensation terms, and{' '}
                  {workspaceType === 'crm_operations'
                    ? 'exact CRM module, action, and data visibility permissions.'
                    : 'Crew Portal workspace details.'}
                </p>
              </div>

              {/* Section: Address & Payment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50/70 p-4 rounded-2xl border border-gray-200">
                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">
                    Payment Type *
                  </label>
                  <select
                    value={paymentType}
                    onChange={(e) => setPaymentType(e.target.value as PaymentType)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 bg-white font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  >
                    <option value="Monthly Salary">Monthly Salary</option>
                    <option value="Freelancer">Freelancer</option>
                    <option value="Commission Based">Commission Based</option>
                    <option value="Per Shoot">Per Shoot</option>
                    <option value="Hourly">Hourly</option>
                    <option value="Intern">Intern</option>
                  </select>
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1">
                    Payment Status
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 bg-white font-bold text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Hold">Hold</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1 flex items-center gap-1">
                    <MapPin size={12} className="text-[#5B3FD9]" /> Address (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Street, City, Pincode"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 bg-white font-medium text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-extrabold text-gray-700 mb-1 flex items-center gap-1">
                    <CreditCard size={12} className="text-[#5B3FD9]" /> Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Bank details or special instructions..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-300 bg-white font-medium text-gray-900 focus:outline-none focus:border-[#5B3FD9]"
                  />
                </div>
              </div>

              {/* Section: Owner-Controlled Module Access Matrix for CRM Operations Staff */}
              {workspaceType === 'crm_operations' ? (
                <div className="pt-2 border-t border-gray-200">
                  <EmployeePermissionMatrixEditor
                    selectedTemplate={permissionTemplate}
                    onTemplateChange={setPermissionTemplate}
                    dataVisibilityScope={dataVisibilityScope}
                    onDataScopeChange={setDataVisibilityScope}
                    actionPermissions={actionPermissions}
                    onActionPermissionsChange={setActionPermissions}
                    employeeName={fullName || 'New CRM Employee'}
                  />
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start gap-3">
                  <Camera size={18} className="text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold">Production Crew Portal Isolation Active</div>
                    <p className="text-[11px] text-blue-800 mt-0.5 leading-relaxed">
                      Because this employee is assigned to the <strong>Production Crew</strong> workspace, they will use the Trufocus Crew Portal (<code>/crew/login</code>) to view their assigned shoots, tasks, attendance, and deliverables. They will not have access to CRM Admin modules.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 6: ACCESS PERMISSIONS & REVIEW (Never displays actual password) */}
          {step === 6 && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h3 className="text-base font-extrabold text-[#111827]">
                  Access Permissions &amp; Review
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Review the employee&apos;s workspace, login setup, and exact access permissions before creating the account.
                </p>
              </div>

              {/* Summary Card */}
              <div className="bg-gray-50 rounded-2xl p-5 border border-gray-200 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Employee Workspace Type
                    </span>
                    <span
                      className={`font-extrabold inline-flex items-center gap-1.5 mt-0.5 px-2.5 py-0.5 rounded-md text-xs ${
                        workspaceType === 'crm_operations'
                          ? 'bg-purple-100 text-[#5B3FD9]'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {workspaceType === 'crm_operations'
                        ? 'CRM Operations Staff'
                        : 'Production Crew Portal'}
                    </span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Engagement &amp; Type
                    </span>
                    <span className="font-extrabold text-gray-900">
                      {engagement === 'in_house' ? 'In-house Staff' : 'Freelancer / Vendor'} ·{' '}
                      {employeeType}
                    </span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Login Configuration
                    </span>
                    <span
                      className={`font-extrabold ${
                        hasLogin ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {hasLogin
                        ? workspaceType === 'production_crew'
                          ? `Crew Portal Login Enabled (PIN: ${crewPin})`
                          : loginMethod === 'invitation'
                          ? 'CRM Login Enabled — Invitation pending'
                          : 'CRM Login Enabled — Temporary password configured'
                        : 'No Login / Directory Only'}
                    </span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Full Name
                    </span>
                    <span className="font-extrabold text-gray-900">{fullName}</span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Email &amp; Phone
                    </span>
                    <span className="font-bold text-gray-800">
                      {email} · {phone}
                    </span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Designation &amp; Department
                    </span>
                    <span className="font-extrabold text-[#5B3FD9]">
                      {designation} ({department})
                    </span>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Payment Type &amp; Status
                    </span>
                    <span className="font-bold text-gray-800">
                      {paymentType} ({paymentStatus})
                    </span>
                  </div>

                  <div className="sm:col-span-2">
                    <span className="text-gray-400 font-bold block text-[10px] uppercase">
                      Assigned Work Roles
                    </span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Array.from(selectedWorkRoleIds).map((roleId) => (
                        <span
                          key={roleId}
                          className="px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-700 font-bold text-[10px]"
                        >
                          {roleId}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Detailed Module & Action Permissions Review for CRM Operations Staff */}
              {workspaceType === 'crm_operations' && (
                <div className="rounded-2xl border border-[#5B3FD9]/25 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={18} className="text-[#5B3FD9]" />
                      <div>
                        <h4 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">
                          Permitted CRM Modules &amp; Action Scope Summary (
                          {enabledCrmModules.length} of {CRM_MODULE_REGISTRY.length} Modules Enabled)
                        </h4>
                        <p className="text-[11px] text-gray-500">
                          Template:{' '}
                          <strong className="text-[#5B3FD9]">
                            {PERMISSION_TEMPLATES[permissionTemplate]?.name || 'Custom Employee'}
                          </strong>{' '}
                          · Default Record Visibility:{' '}
                          <strong className="text-gray-800">
                            {DATA_VISIBILITY_SCOPE_LABELS[dataVisibilityScope]?.label}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(5)}
                      className="px-3 py-1.5 rounded-lg border border-purple-200 bg-purple-50 text-[#5B3FD9] font-extrabold text-[11px] hover:bg-purple-100 cursor-pointer"
                    >
                      Modify Module Permissions
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {enabledCrmModules.map((mod) => {
                      const mp = actionPermissions[mod.id]
                      const enabledActions = mod.supportedActions.filter((a) =>
                        a === 'export' ? Boolean(mp?.export || mp?.export_share) : Boolean(mp?.[a])
                      )
                      return (
                        <div
                          key={mod.id}
                          className="p-3 rounded-xl bg-purple-50/40 border border-purple-200/80 space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-gray-900 text-xs">{mod.label}</span>
                            <span className="text-[10px] font-bold text-[#5B3FD9] bg-white px-2 py-0.5 rounded border border-purple-200">
                              {
                                DATA_VISIBILITY_SCOPE_LABELS[
                                  mp?.data_scope || dataVisibilityScope
                                ]?.label
                              }
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {enabledActions.map((act) => (
                              <span
                                key={act}
                                className="px-1.5 py-0.5 rounded bg-white text-gray-700 border border-gray-200 text-[10px] font-bold uppercase"
                              >
                                {act}
                              </span>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Conditional Alert Notice */}
              {hasLogin ? (
                <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 text-[#5B3FD9] text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 size={18} className="shrink-0" />
                  <span>
                    {workspaceType === 'production_crew'
                      ? `Crew Portal Login enabled — ${fullName} will log in at /crew/login using PIN ${crewPin}.`
                      : loginMethod === 'invitation'
                      ? `CRM Login enabled — An email invitation link will be sent to ${email} so the employee can set their own password.`
                      : `CRM Login enabled — Temporary password has been securely configured and validated for ${email}.`}
                  </span>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
                  <UserX size={18} className="shrink-0 text-amber-700" />
                  <span>
                    Login disabled — Directory-only team member. Will be saved to Team Directory and assignable to Work Orders without a login account.
                  </span>
                </div>
              )}

              {submitError && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle size={18} className="shrink-0 text-red-600 mt-0.5" />
                    <div>
                      <p className="font-extrabold text-red-800">Creation Could Not Complete</p>
                      <p className="font-semibold text-red-700 mt-0.5">{submitError.message}</p>
                      <p className="text-[11px] font-mono text-red-500 mt-1">
                        Reference ID: {submitError.traceId}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleCreate(true)}
                    className="shrink-0 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} /> Retry Now
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation Controls */}
        <div className="px-6 py-5 border-t border-[#E5E7EB] bg-white rounded-2xl border flex items-center justify-between shadow-xs">
          <button
            type="button"
            disabled={step === 1 || isSubmitting}
            onClick={handleBack}
            className="ui-button-text min-h-[44px] px-5 py-2.5 text-[15px] font-extrabold rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40 transition-colors flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft size={16} /> Back
          </button>

          {step < 6 ? (
            <button
              type="button"
              onClick={handleNext}
              className="ui-button-text min-h-[44px] px-6 py-2.5 text-[15px] font-extrabold rounded-xl bg-[#5B3FD9] hover:bg-[#4C34C3] text-white flex items-center gap-2 shadow-md shadow-[#5B3FD9]/20 transition-all cursor-pointer"
            >
              Next Step <ArrowRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleCreate(Boolean(submitError))}
              className="ui-button-text min-h-[44px] px-7 py-2.5 text-[15px] font-extrabold rounded-xl bg-[#5B3FD9] hover:bg-[#4C34C3] text-white flex items-center gap-2 shadow-lg shadow-[#5B3FD9]/25 transition-all cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={18} /> {isSubmitting ? 'Creating...' : 'Create Team Member'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
