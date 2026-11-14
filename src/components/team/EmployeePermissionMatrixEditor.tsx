import { useState } from 'react'
import {
  ShieldCheck,
  CheckSquare,
  Square,
  Eye,
  Lock,
  Sparkles,
  CheckCircle2,
  Database,
  LayoutGrid,
} from 'lucide-react'
import type {
  CrmModuleId,
  DataVisibilityScope,
  EmployeeActionPermissionsMap,
  ModuleCrudPermission,
  PermissionTemplateId,
} from '@/types/teamAccess'
import {
  CRM_MODULE_REGISTRY,
  DATA_VISIBILITY_SCOPE_LABELS,
  PERMISSION_TEMPLATES,
  buildEmptyActionPermissions,
  buildFullActionPermissions,
  makeModulePerm,
} from '@/services/permissionService'

interface EmployeePermissionMatrixEditorProps {
  selectedTemplate: PermissionTemplateId
  onTemplateChange: (templateId: PermissionTemplateId) => void
  dataVisibilityScope: DataVisibilityScope
  onDataScopeChange: (scope: DataVisibilityScope) => void
  actionPermissions: Record<CrmModuleId, ModuleCrudPermission>
  onActionPermissionsChange: (next: Record<CrmModuleId, ModuleCrudPermission>) => void
  employeeName?: string
}

const ACTION_LABELS: Record<string, string> = {
  view: 'View',
  reply: 'Reply',
  create: 'Create',
  edit: 'Edit',
  delete: 'Delete',
  assign: 'Assign',
  approve: 'Approve',
  export: 'Export',
  manage: 'Manage',
}

export function EmployeePermissionMatrixEditor({
  selectedTemplate,
  onTemplateChange,
  dataVisibilityScope,
  onDataScopeChange,
  actionPermissions,
  onActionPermissionsChange,
  employeeName,
}: EmployeePermissionMatrixEditorProps) {
  const [showPreview, setShowPreview] = useState(false)

  const handleSelectTemplate = (tplId: PermissionTemplateId) => {
    onTemplateChange(tplId)
    const tpl = PERMISSION_TEMPLATES[tplId]
    if (tpl) {
      onDataScopeChange(tpl.default_data_scope)
      const cloned = {} as Record<CrmModuleId, ModuleCrudPermission>
      for (const [k, v] of Object.entries(tpl.action_permissions) as Array<
        [CrmModuleId, ModuleCrudPermission]
      >) {
        cloned[k] = { ...v }
      }
      onActionPermissionsChange(cloned)
    }
  }

  const handleSelectAll = () => {
    onTemplateChange('custom_employee')
    onActionPermissionsChange(buildFullActionPermissions())
  }

  const handleDeselectAll = () => {
    onTemplateChange('custom_employee')
    onActionPermissionsChange(buildEmptyActionPermissions(dataVisibilityScope))
  }

  const handleToggleModule = (modId: CrmModuleId) => {
    const current = actionPermissions[modId] || makeModulePerm({ view: false }, dataVisibilityScope)
    const nextEnabled = !current.view
    const modEntry = CRM_MODULE_REGISTRY.find((m) => m.id === modId)
    const nextPerm = makeModulePerm(
      nextEnabled
        ? {
            view: true,
            create: modEntry?.supportedActions.includes('create') ?? false,
            edit: modEntry?.supportedActions.includes('edit') ?? false,
            reply: modEntry?.supportedActions.includes('reply') ?? false,
            delete: false,
            assign: false,
            approve: false,
            export: false,
            export_share: false,
            manage: false,
            data_scope: current.data_scope || dataVisibilityScope,
          }
        : { view: false },
      current.data_scope || dataVisibilityScope
    )
    onTemplateChange('custom_employee')
    onActionPermissionsChange({
      ...actionPermissions,
      [modId]: nextPerm,
    })
  }

  const handleToggleAction = (
    modId: CrmModuleId,
    actionKey: 'view' | 'create' | 'edit' | 'delete' | 'assign' | 'approve' | 'export' | 'manage' | 'reply'
  ) => {
    const current = actionPermissions[modId] || makeModulePerm({ view: true }, dataVisibilityScope)
    if (actionKey === 'view') {
      handleToggleModule(modId)
      return
    }
    const currentVal = Boolean(
      actionKey === 'export' ? current.export ?? current.export_share : (current as any)[actionKey]
    )
    const nextVal = !currentVal
    const nextPerm: ModuleCrudPermission = {
      ...current,
      view: true,
      [actionKey]: nextVal,
    }
    if (actionKey === 'export') {
      nextPerm.export = nextVal
      nextPerm.export_share = nextVal
    }
    onTemplateChange('custom_employee')
    onActionPermissionsChange({
      ...actionPermissions,
      [modId]: nextPerm,
    })
  }

  const handleModuleScopeChange = (modId: CrmModuleId, scope: DataVisibilityScope) => {
    const current = actionPermissions[modId] || makeModulePerm({ view: true }, scope)
    onActionPermissionsChange({
      ...actionPermissions,
      [modId]: {
        ...current,
        data_scope: scope,
      },
    })
  }

  const enabledModulesCount = CRM_MODULE_REGISTRY.filter(
    (m) => Boolean(actionPermissions[m.id]?.view)
  ).length

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#5B3FD9]/10 via-purple-50 to-indigo-50 border border-[#5B3FD9]/20 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-[#5B3FD9] text-white flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h4 className="text-sm font-extrabold text-[#111827] uppercase tracking-tight">
              MODULE ACCESS & PERMISSIONS
            </h4>
            <p className="text-xs text-gray-600 font-medium">
              Owner-controlled module visibility, granular action permissions, and data-level record visibility.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-white border border-purple-200 text-[#5B3FD9] font-extrabold text-xs">
            {enabledModulesCount} of {CRM_MODULE_REGISTRY.length} Modules Enabled
          </span>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className={`px-3.5 py-1.5 rounded-xl font-extrabold text-xs flex items-center gap-1.5 border transition-all cursor-pointer ${
              showPreview
                ? 'bg-[#5B3FD9] text-white border-[#5B3FD9]'
                : 'bg-white text-gray-800 border-gray-200 hover:border-[#5B3FD9]'
            }`}
          >
            <Eye size={14} /> {showPreview ? 'Hide Access Preview' : 'Preview Employee Access'}
          </button>
        </div>
      </div>

      {/* 1. Permission Templates Presets */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-extrabold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles size={14} className="text-[#5B3FD9]" /> 1. Permission Templates (Editable Presets)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              className="px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-extrabold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <CheckSquare size={12} /> Select All Modules & Actions
            </button>
            <button
              type="button"
              onClick={handleDeselectAll}
              className="px-3 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 font-extrabold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Square size={12} /> Deselect All
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {(Object.values(PERMISSION_TEMPLATES) as Array<
            (typeof PERMISSION_TEMPLATES)[PermissionTemplateId]
          >).map((tpl) => {
            const isSelected = selectedTemplate === tpl.id
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#5B3FD9] bg-purple-50/60 ring-2 ring-[#5B3FD9]/15'
                    : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-xs text-gray-900">{tpl.name}</span>
                  {isSelected && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#5B3FD9] text-white">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 leading-snug">
                  {tpl.description}
                </p>
              </button>
            )
          })}
        </div>
      </div>

      {/* 2. Data-Level Visibility Scope */}
      <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-2.5">
        <label className="text-xs font-extrabold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
          <Database size={14} className="text-[#5B3FD9]" /> 2. Default Data-Level Record Visibility
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {(
            Object.entries(DATA_VISIBILITY_SCOPE_LABELS) as Array<
              [DataVisibilityScope, { label: string; description: string }]
            >
          ).map(([scopeKey, info]) => {
            const active = dataVisibilityScope === scopeKey
            return (
              <button
                key={scopeKey}
                type="button"
                onClick={() => {
                  onDataScopeChange(scopeKey)
                  const next = { ...actionPermissions }
                  for (const k of Object.keys(next) as CrmModuleId[]) {
                    next[k] = { ...next[k], data_scope: scopeKey }
                  }
                  onActionPermissionsChange(next)
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#5B3FD9] bg-white shadow-xs ring-2 ring-[#5B3FD9]/15'
                    : 'border-gray-200 bg-white/70 hover:bg-white'
                }`}
              >
                <span className="font-extrabold text-xs text-gray-900 block">{info.label}</span>
                <span className="text-[11px] text-gray-500 mt-0.5 block leading-snug">
                  {info.description}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Interactive Employee Access Preview Panel */}
      {showPreview && (
        <div className="p-5 rounded-2xl bg-[#1E1B3A] text-white border border-purple-500/30 space-y-4 shadow-lg">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-300 block">
                LIVE ACCESS SIMULATION
              </span>
              <h5 className="text-sm font-extrabold text-white">
                What {employeeName || 'this employee'} will see after login
              </h5>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-white/10 text-purple-200 text-xs font-mono">
              Scope: {DATA_VISIBILITY_SCOPE_LABELS[dataVisibilityScope].label}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
              <span className="font-extrabold text-emerald-400 uppercase text-[11px] flex items-center gap-1.5">
                <CheckCircle2 size={14} /> Permitted CRM Modules ({enabledModulesCount})
              </span>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {CRM_MODULE_REGISTRY.filter((m) => Boolean(actionPermissions[m.id]?.view)).map(
                  (mod) => {
                    const perm = actionPermissions[mod.id]
                    const activeActs = mod.supportedActions.filter((a) =>
                      a === 'export'
                        ? Boolean(perm?.export ?? perm?.export_share)
                        : Boolean((perm as any)?.[a])
                    )
                    return (
                      <div
                        key={mod.id}
                        className="p-2 rounded-lg bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="font-bold text-white">{mod.label}</span>
                        <div className="flex flex-wrap gap-1">
                          {activeActs.map((a) => (
                            <span
                              key={a}
                              className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase"
                            >
                              {ACTION_LABELS[a] || a}
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  }
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
              <span className="font-extrabold text-red-400 uppercase text-[11px] flex items-center gap-1.5">
                <Lock size={14} /> Restricted / Blocked Modules (
                {CRM_MODULE_REGISTRY.length - enabledModulesCount})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CRM_MODULE_REGISTRY.filter((m) => !actionPermissions[m.id]?.view).map((mod) => (
                  <span
                    key={mod.id}
                    className="px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-400/25 text-red-200 text-[11px] font-semibold"
                  >
                    {mod.label} (No Access)
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-gray-300 pt-2">
                 Restricted modules are hidden from the sidebar and dashboard, and direct URL or API requests return <strong>403 Access Denied</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. Granular Module & Action Matrix */}
      <div className="space-y-2.5">
        <label className="text-xs font-extrabold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
          <LayoutGrid size={14} className="text-[#5B3FD9]" /> 3. Module & Action-Level Permissions
        </label>

        <div className="border border-gray-200 rounded-2xl overflow-hidden bg-white divide-y divide-gray-100">
          {CRM_MODULE_REGISTRY.map((mod) => {
            const perm =
              actionPermissions[mod.id] || makeModulePerm({ view: false }, dataVisibilityScope)
            const isEnabled = Boolean(perm.view)
            const modScope = perm.data_scope || dataVisibilityScope

            return (
              <div
                key={mod.id}
                className={`p-4 transition-colors ${
                  isEnabled ? 'bg-white' : 'bg-gray-50/60 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Module Toggle */}
                  <div className="flex items-center gap-3 min-w-[220px]">
                    <button
                      type="button"
                      onClick={() => handleToggleModule(mod.id)}
                      className={`w-10 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        isEnabled ? 'bg-[#5B3FD9]' : 'bg-gray-300'
                      }`}
                      aria-label={`Toggle ${mod.label}`}
                    >
                      <div
                        className={`size-5 rounded-full bg-white shadow-xs transition-transform ${
                          isEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-xs text-gray-900">{mod.label}</span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                            isEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-gray-100 text-gray-500 border border-gray-200'
                          }`}
                        >
                          {isEnabled ? 'Enabled' : 'No Access'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500">{mod.description}</p>
                    </div>
                  </div>

                  {/* Per-Module Data Scope Selector */}
                  {isEnabled && mod.supportsDataScope && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-gray-400">Records:</span>
                      <select
                        value={modScope}
                        onChange={(e) =>
                          handleModuleScopeChange(mod.id, e.target.value as DataVisibilityScope)
                        }
                        className="h-7 px-2 rounded-lg border border-gray-200 bg-gray-50 text-[11px] font-bold text-gray-700 focus:outline-none focus:border-[#5B3FD9]"
                      >
                        <option value="own_records">Own Records Only</option>
                        <option value="assigned_records">Assigned Records Only</option>
                        <option value="department_records">Department Records</option>
                        <option value="all_records">All Company Records</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Action Pills */}
                {isEnabled && (
                  <div className="mt-3 pt-2.5 border-t border-gray-100 flex flex-wrap items-center gap-2 pl-13">
                    <span className="text-[10px] font-extrabold uppercase text-gray-400 mr-1">
                      Actions:
                    </span>
                    {mod.supportedActions.map((actKey) => {
                      const checked =
                        actKey === 'export'
                          ? Boolean(perm.export ?? perm.export_share)
                          : Boolean((perm as any)[actKey])
                      return (
                        <button
                          key={actKey}
                          type="button"
                          onClick={() => handleToggleAction(mod.id, actKey)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border flex items-center gap-1.5 transition-all cursor-pointer ${
                            checked
                              ? 'bg-[#5B3FD9]/10 text-[#5B3FD9] border-[#5B3FD9]/30'
                              : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          <div
                            className={`size-3.5 rounded flex items-center justify-center ${
                              checked ? 'bg-[#5B3FD9] text-white' : 'border border-gray-300 bg-white'
                            }`}
                          >
                            {checked && <span className="text-[9px] leading-none">✓</span>}
                          </div>
                          {ACTION_LABELS[actKey] || actKey}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

