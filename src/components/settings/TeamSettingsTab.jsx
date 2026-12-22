import { useState, useEffect, useMemo } from 'react'
import DealTeamRolesSection from './DealTeamRolesSection'
import GoalsTab from './GoalsTab'
import { supabase } from '../../supabase'
import { PERMISSION_AREAS, SCOPEABLE_AREAS, TECH_DEFAULT_PERMISSIONS } from '../../hooks/usePermissions'

function effectiveDefault(baseRole, areaKey) {
  if (baseRole === 'technician') return TECH_DEFAULT_PERMISSIONS[areaKey] ?? 'none'
  return 'write'
}

// Default role templates seeded for every new org (editable per org)
const DEFAULT_ROLE_TEMPLATES = [
  {
    name: 'Sales Rep',
    description: 'Creates and manages proposals, clients, and pipeline',
    base_role: 'rep',
    is_admin: false,
    permissions: {
      dashboard: 'write', proposals: 'write', clients: 'write', pipeline: 'write', tasks: 'write',
      jobs: 'read', serviceTickets: 'read', dispatch: 'none',
      invoices: 'read', purchaseOrders: 'none', inventory: 'none',
      contracts: 'read', vendors: 'none', productLibrary: 'read',
      reports: 'none', settings: 'none',
    },
  },
  {
    name: 'Project Manager',
    description: 'Manages active jobs, purchase orders, and field operations',
    base_role: 'project_manager',
    is_admin: false,
    permissions: {
      dashboard: 'write', proposals: 'read', clients: 'read', pipeline: 'none', tasks: 'write',
      jobs: 'write', serviceTickets: 'write', dispatch: 'write',
      invoices: 'read', purchaseOrders: 'write', inventory: 'write',
      contracts: 'read', vendors: 'write', productLibrary: 'read',
      reports: 'read', settings: 'none',
    },
  },
  {
    name: 'Field Tech',
    description: 'Field access — jobs, service tickets, tasks, inventory, and profile settings',
    base_role: 'technician',
    is_admin: false,
    permissions: {
      dashboard: 'none', proposals: 'none', clients: 'none', pipeline: 'none', tasks: 'read',
      jobs: 'write', serviceTickets: 'write', dispatch: 'read',
      invoices: 'none', purchaseOrders: 'none', inventory: 'read',
      contracts: 'none', vendors: 'none', productLibrary: 'none',
      reports: 'none', settings: 'write',
    },
  },
  {
    name: 'Admin',
    description: 'Full access to everything — manages team, settings, and all features',
    base_role: 'admin',
    is_admin: true,
    permissions: {},
  },
]

// ── Permission level selector ─────────────────────────────────────────────────
const LEVELS = ['none', 'read', 'write']
const LEVEL_LABELS = { none: 'None', read: 'View', write: 'Full' }
const LEVEL_COLORS = {
  none:  'text-fp-muted',
  read:  'text-blue-400',
  write: 'text-green-400',
}

function LevelToggle({ value, onChange, disabled }) {
  return (
    <div className="flex rounded-lg overflow-hidden border border-fp-border bg-fp-inset text-xs">
      {LEVELS.map(lvl => (
        <button
          key={lvl}
          disabled={disabled}
          onClick={() => onChange(lvl)}
          className={`px-2.5 py-1 font-medium transition-colors ${
            value === lvl
              ? lvl === 'none' ? 'bg-fp-muted/20 text-fp-text'
              : lvl === 'read' ? 'bg-blue-500/20 text-blue-400'
              : 'bg-green-500/20 text-green-400'
              : 'text-fp-muted hover:text-fp-text'
          } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
        >
          {LEVEL_LABELS[lvl]}
        </button>
      ))}
    </div>
  )
}

// ── Scope toggle (Own / All) ──────────────────────────────────────────────────
function ScopeToggle({ value, onChange, disabled }) {
  return (
    <div className="flex rounded-lg overflow-hidden border border-fp-border bg-fp-inset text-xs">
      {['own', 'all'].map(s => (
        <button
          key={s}
          disabled={disabled}
          onClick={() => onChange(s)}
          className={`px-2.5 py-1 font-medium transition-colors capitalize ${
            value === s
              ? s === 'own' ? 'bg-purple-500/20 text-purple-400' : 'bg-fp-brand/20 text-fp-brand'
              : 'text-fp-muted hover:text-fp-text'
          } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
        >
          {s === 'own' ? 'Own' : 'All'}
        </button>
      ))}
    </div>
  )
}

// ── Permission matrix for role editing ────────────────────────────────────────
const TECH_SALES_AREAS = new Set(['dashboard', 'proposals', 'pipeline', 'clients', 'invoices', 'purchaseOrders', 'contracts', 'vendors', 'productLibrary', 'reports'])

function PermissionMatrix({ permissions, scopes, onChange, onScopeChange, isAdminRole, baseRole = 'rep' }) {
  const grouped = useMemo(() => {
    const groups = {}
    for (const area of PERMISSION_AREAS) {
      if (!groups[area.group]) groups[area.group] = []
      groups[area.group].push(area)
    }
    return groups
  }, [])

  return (
    <div className="space-y-4">
      {isAdminRole && (
        <div className="bg-fp-brand/10 border border-fp-brand/30 rounded-lg px-3 py-2 text-xs text-fp-brand">
          Admin roles bypass all permission checks — members have full access to everything.
        </div>
      )}
      {!isAdminRole && baseRole === 'technician' && (
        <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-3 py-2.5 text-xs text-yellow-400 space-y-1">
          <p className="font-semibold">Technician defaults are applied automatically.</p>
          <p className="text-yellow-400/80">Techs get access to Jobs, Service Tickets, Dispatch (read), and Settings by default — sales and admin areas are hidden. If this role needs elevated privileges beyond the tech baseline, consider creating a separate custom role instead.</p>
        </div>
      )}
      {Object.entries(grouped).map(([group, areas]) => (
        <div key={group}>
          <p className="text-fp-muted text-xs font-semibold uppercase tracking-wider mb-2">{group}</p>
          <div className="space-y-1">
            {areas.map(area => {
              const level = isAdminRole ? 'write' : (permissions[area.key] ?? effectiveDefault(baseRole, area.key))
              const scopeable = SCOPEABLE_AREAS.has(area.key)
              const showScope = scopeable && level !== 'none'
              const isTechIrrelevant = baseRole === 'technician' && TECH_SALES_AREAS.has(area.key)
              return (
                <div key={area.key} className="flex items-center justify-between py-1.5 gap-2">
                  <div className="flex-1 min-w-0">
                    <span className={`text-sm ${isAdminRole ? 'text-fp-muted' : 'text-fp-text'}`}>{area.label}</span>
                    {isTechIrrelevant && <span className="ml-2 text-[10px] text-fp-muted/60 italic">not applicable for techs</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {showScope && (
                      <ScopeToggle
                        value={isAdminRole ? 'all' : (scopes?.[area.key] ?? 'all')}
                        onChange={v => onScopeChange(area.key, v)}
                        disabled={isAdminRole}
                      />
                    )}
                    <LevelToggle
                      value={level}
                      onChange={v => onChange(area.key, v)}
                      disabled={isAdminRole}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── User permission overrides (vs role defaults) ───────────────────────────────
function UserPermissionOverrides({ rolePermissions, roleScopes, overrides, scopeOverrides, onChange, onScopeChange, isAdminRole }) {
  const grouped = useMemo(() => {
    const groups = {}
    for (const area of PERMISSION_AREAS) {
      if (!groups[area.group]) groups[area.group] = []
      groups[area.group].push(area)
    }
    return groups
  }, [])

  return (
    <div className="space-y-4">
      {isAdminRole && (
        <div className="bg-fp-brand/10 border border-fp-brand/30 rounded-lg px-3 py-2 text-xs text-fp-brand">
          This is an admin role — no restrictions apply.
        </div>
      )}
      {!isAdminRole && (
        <p className="text-fp-muted text-xs">
          Showing role defaults. Toggle any area to override for this user specifically.
          <span className="ml-1 text-yellow-400">Yellow = overridden</span>.
        </p>
      )}
      {Object.entries(grouped).map(([group, areas]) => (
        <div key={group}>
          <p className="text-fp-muted text-xs font-semibold uppercase tracking-wider mb-2">{group}</p>
          <div className="space-y-1">
            {areas.map(area => {
              const roleDefault  = rolePermissions?.[area.key] ?? 'write'
              const override     = overrides?.[area.key]
              const effective    = override ?? roleDefault
              const isOverridden = override !== undefined && override !== roleDefault

              const roleScopeDefault  = roleScopes?.[area.key] ?? 'all'
              const scopeOverride     = scopeOverrides?.[area.key]
              const effectiveScope    = scopeOverride ?? roleScopeDefault
              const isScopeOverridden = scopeOverride !== undefined && scopeOverride !== roleScopeDefault

              const scopeable  = SCOPEABLE_AREAS.has(area.key)
              const showScope  = scopeable && effective !== 'none'
              const anyChanged = isOverridden || isScopeOverridden

              return (
                <div key={area.key} className={`flex items-center justify-between py-1.5 rounded px-1 -mx-1 gap-2 ${anyChanged ? 'bg-yellow-500/5' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <span className={`text-sm ${isAdminRole ? 'text-fp-muted' : 'text-fp-text'}`}>{area.label}</span>
                    {isOverridden && (
                      <span className="ml-2 text-xs text-yellow-400">(role: {LEVEL_LABELS[roleDefault]})</span>
                    )}
                    {isScopeOverridden && (
                      <span className="ml-2 text-xs text-yellow-400">(role: {roleScopeDefault})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {anyChanged && (
                      <button
                        onClick={() => { onChange(area.key, null); onScopeChange(area.key, null) }}
                        className="text-xs text-fp-muted hover:text-fp-text transition-colors"
                        title="Reset to role defaults"
                      >
                        ↺
                      </button>
                    )}
                    {showScope && (
                      <ScopeToggle
                        value={isAdminRole ? 'all' : effectiveScope}
                        onChange={v => onScopeChange(area.key, v === roleScopeDefault ? null : v)}
                        disabled={isAdminRole}
                      />
                    )}
                    <LevelToggle
                      value={isAdminRole ? 'write' : effective}
                      onChange={v => onChange(area.key, v === roleDefault ? null : v)}
                      disabled={isAdminRole}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Role modal ────────────────────────────────────────────────────────────────
function RoleModal({ role, orgId, onSave, onClose }) {
  const [form, setForm] = useState({
    name: role?.name || '',
    description: role?.description || '',
    base_role: role?.base_role || 'rep',
    permissions: role?.permissions || {},
    scopes: role?.scopes || {},
    is_admin: role?.is_admin || false,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const handleSave = async () => {
    if (!form.name.trim()) { setError('Role name is required'); return }
    setSaving(true); setError(null)
    const payload = { ...form, org_id: orgId }
    let result
    if (role?.id) {
      result = await supabase.from('org_roles').update(payload).eq('id', role.id).select().single()
    } else {
      result = await supabase.from('org_roles').insert(payload).select().single()
    }
    setSaving(false)
    if (result.error) { setError(result.error.message); return }
    onSave(result.data)
  }

  const inputClass = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-12 px-4 overflow-y-auto">
      <div className="bg-fp-card border border-fp-border rounded-2xl w-full max-w-lg mb-12">
        <div className="flex items-center justify-between px-6 py-4 border-b border-fp-border">
          <h3 className="text-fp-text font-bold text-base">{role?.id ? 'Edit Role' : 'New Role'}</h3>
          <button onClick={onClose} className="text-fp-muted hover:text-fp-text transition-colors text-xl leading-none">✕</button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <p className="text-red-400 text-sm bg-red-400/10 rounded-lg px-3 py-2">{error}</p>}

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-fp-muted text-xs mb-1 block">Role Name</label>
              <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Sales Rep, Field Tech" className={inputClass} />
            </div>
            <div className="col-span-2">
              <label className="text-fp-muted text-xs mb-1 block">Description (optional)</label>
              <input value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                placeholder="What does this role do?" className={inputClass} />
            </div>
            <div>
              <label className="text-fp-muted text-xs mb-1 block">Nav Template</label>
              <select value={form.base_role} onChange={e => setForm(p => ({ ...p, base_role: e.target.value }))} className={inputClass}>
                <option value="rep">Sales Rep</option>
                <option value="project_manager">Project Manager</option>
                <option value="technician">Technician</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="flex items-center gap-3 pt-5">
              <button
                onClick={() => setForm(p => ({ ...p, is_admin: !p.is_admin }))}
                className={`w-10 h-5 rounded-full transition-colors flex items-center px-0.5 ${form.is_admin ? 'bg-fp-brand' : 'bg-fp-inset border border-fp-border'}`}
              >
                <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${form.is_admin ? 'translate-x-5' : ''}`} />
              </button>
              <span className="text-fp-muted text-xs">Full admin access</span>
            </div>
          </div>

          <div className="border-t border-fp-border pt-4">
            <p className="text-fp-text text-sm font-semibold mb-3">Default Permissions</p>
            <PermissionMatrix
              permissions={form.permissions}
              scopes={form.scopes}
              isAdminRole={form.is_admin}
              baseRole={form.base_role}
              onChange={(key, val) => setForm(p => ({ ...p, permissions: { ...p.permissions, [key]: val } }))}
              onScopeChange={(key, val) => setForm(p => ({ ...p, scopes: { ...p.scopes, [key]: val } }))}
            />
          </div>
        </div>

        <div className="flex gap-3 px-6 py-4 border-t border-fp-border">
          <button onClick={onClose} className="flex-1 py-2 text-sm border border-fp-border text-fp-muted rounded-lg hover:text-fp-text transition-colors">
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 py-2 text-sm font-semibold bg-fp-brand text-white rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
            {saving ? 'Saving...' : 'Save Role'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Member edit modal ─────────────────────────────────────────────────────────
function MemberModal({ member, roles, laborRates = [], onSave, onClose }) {
  const [tab, setTab] = useState('info')
  const [info, setInfo] = useState({
    full_name: member.full_name || '',
    job_title: member.job_title || '',
    phone: member.phone || '',
    org_role: member.org_role || 'rep',
    labor_role: member.labor_role || '',
  })
  const [roleId, setRoleId] = useState(member.org_role_id || '')
  const [overrides, setOverrides] = useState(member.permission_overrides || {})
  const [scopeOverrides, setScopeOverrides] = useState(member.scope_overrides || {})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const selectedRole = roles.find(r => r.id === roleId) || null

  const handleOverride = (key, val) => {
    setOverrides(prev => {
      const next = { ...prev }
      if (val === null) { delete next[key] } else { next[key] = val }
      return next
    })
  }

  const handleScopeOverride = (key, val) => {
    setScopeOverrides(prev => {
      const next = { ...prev }
      if (val === null) { delete next[key] } else { next[key] = val }
      return next
    })
  }

  const overrideCount = Object.keys(overrides).length + Object.keys(scopeOverrides).length

  const handleSave = async () => {
    setSaving(true); setError(null)
    const { error } = await supabase.from('profiles').update({
      full_name: info.full_name,
      job_title: info.job_title || null,
      phone: info.phone || null,
      org_role: info.org_role,
      org_role_id: roleId || null,
      labor_role: info.labor_role || null,
      permission_overrides: overrides,
      scope_overrides: scopeOverrides,
    }).eq('id', member.id)
    setSaving(false)
    if (error) { setError(error.message); return }
    onSave({
      ...member,
      full_name: info.full_name,
      job_title: info.job_title,
      phone: info.phone,
      org_role: info.org_role,
      org_role_id: roleId || null,
      permission_overrides: overrides,
      scope_overrides: scopeOverrides,
      org_roles: selectedRole,
    })
  }

  const rolePerms = selectedRole
    ? {
        ...Object.fromEntries(PERMISSION_AREAS.map(a => [a.key, effectiveDefault(selectedRole.base_role, a.key)])),
        ...(selectedRole.permissions || {}),
      }
    : null
  const roleScopes = selectedRole?.scopes || null

  const inputClass = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-12 px-4 overflow-y-auto">
      <div className={`bg-fp-card border border-fp-border rounded-2xl w-full mb-12 ${tab === 'targets' ? 'max-w-4xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-fp-border">
          <div>
            <h3 className="text-fp-text font-bold text-base">{member.full_name || member.email}</h3>
            <p className="text-fp-muted text-xs mt-0.5">{member.email}</p>
          </div>
          <button onClick={onClose} className="text-fp-muted hover:text-fp-text transition-colors text-xl leading-none">✕</button>
        </div>

        {/* Inner tabs */}
        <div className="flex gap-1 px-6 pt-3 border-b border-fp-border">
          {[['info', 'Info'], ['permissions', 'Permissions'], ['targets', 'Targets']].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
                tab === k ? 'border-fp-brand text-fp-brand' : 'border-transparent text-fp-muted hover:text-fp-text'
              }`}>
              {l}
              {k === 'permissions' && overrideCount > 0 && (
                <span className="ml-1.5 text-xs text-yellow-400">({overrideCount})</span>
              )}
            </button>
          ))}
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <p className="text-red-400 text-sm bg-red-400/10 rounded-lg px-3 py-2">{error}</p>}

          {tab === 'targets' && <GoalsTab focusProfileId={member.id} />}

          {tab === 'info' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="text-fp-muted text-xs mb-1 block">Full Name</label>
                  <input value={info.full_name} onChange={e => setInfo(p => ({ ...p, full_name: e.target.value }))}
                    placeholder="Jane Smith" className={inputClass} />
                </div>
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Job Title</label>
                  <input value={info.job_title} onChange={e => setInfo(p => ({ ...p, job_title: e.target.value }))}
                    placeholder="e.g. Sales Rep" className={inputClass} />
                </div>
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Phone</label>
                  <input value={info.phone} onChange={e => setInfo(p => ({ ...p, phone: e.target.value }))}
                    placeholder="(555) 000-0000" className={inputClass} />
                </div>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Email</label>
                <input value={member.email} disabled className={inputClass + ' opacity-50 cursor-not-allowed'} />
                <p className="text-fp-muted text-xs mt-1">Email is managed by the member in their account settings.</p>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">System Role</label>
                <select value={info.org_role} onChange={e => setInfo(p => ({ ...p, org_role: e.target.value }))} className={inputClass}>
                  <option value="rep">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <p className="text-fp-muted text-xs mt-1">Admins bypass all permission checks and can manage team settings.</p>
              </div>
              {laborRates.length > 0 && (
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Labor Rate Card Role</label>
                  <select value={info.labor_role} onChange={e => setInfo(p => ({ ...p, labor_role: e.target.value }))} className={inputClass}>
                    <option value="">— Not set —</option>
                    {laborRates.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <p className="text-fp-muted text-xs mt-1">Used to calculate labor cost when this person logs time on a job.</p>
                </div>
              )}
            </>
          )}

          {tab === 'permissions' && (
            <>
              <div>
                <label className="text-fp-muted text-xs mb-1.5 block font-semibold">Assigned Role</label>
                <select
                  value={roleId}
                  onChange={e => { setRoleId(e.target.value); setOverrides({}) }}
                  className={inputClass}
                >
                  <option value="">No custom role (full access)</option>
                  {roles.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                {selectedRole?.description && (
                  <p className="text-fp-muted text-xs mt-1.5">{selectedRole.description}</p>
                )}
              </div>

              <div className="border-t border-fp-border pt-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-fp-text text-sm font-semibold">Permission Overrides</p>
                  {overrideCount > 0 && (
                    <span className="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded-full">
                      {overrideCount} override{overrideCount !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <UserPermissionOverrides
                  rolePermissions={rolePerms}
                  roleScopes={roleScopes}
                  overrides={overrides}
                  scopeOverrides={scopeOverrides}
                  onChange={handleOverride}
                  onScopeChange={handleScopeOverride}
                  isAdminRole={selectedRole?.is_admin || info.org_role === 'admin'}
                />
              </div>
            </>
          )}
        </div>

        <div className="flex gap-3 px-6 py-4 border-t border-fp-border">
          <button onClick={onClose} className="flex-1 py-2 text-sm border border-fp-border text-fp-muted rounded-lg hover:text-fp-text transition-colors">
            {tab === 'targets' ? 'Close' : 'Cancel'}
          </button>
          {tab !== 'targets' && <button onClick={handleSave} disabled={saving}
            className="flex-1 py-2 text-sm font-semibold bg-fp-brand text-white rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
            {saving ? 'Saving...' : 'Save'}
          </button>}
        </div>
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
export default function TeamSettingsTab({ featureDesignerOnly }) {
  const [tab, setTab] = useState('members')
  const [roles, setRoles] = useState([])
  const [members, setMembers] = useState([])
  const [laborRates, setLaborRates] = useState([])
  const [orgId, setOrgId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [currentUserId, setCurrentUserId] = useState(null)
  const [currentOrgRole, setCurrentOrgRole] = useState(null)
  const [removingId, setRemovingId] = useState(null)

  const [showInvite, setShowInvite] = useState(false)
  const [inviteForm, setInviteForm] = useState({ email: '', full_name: '', org_role: 'rep', org_role_id: '' })
  const [inviting, setInviting] = useState(false)
  const [inviteError, setInviteError] = useState(null)
  const [inviteSuccess, setInviteSuccess] = useState(null)

  const [editRole, setEditRole] = useState(null)   // null = closed, {} = new, {id,...} = edit
  const [editMember, setEditMember] = useState(null)

  const [deletingRoleId, setDeletingRoleId] = useState(null)

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: profile } = await supabase.from('profiles').select('org_id, org_role').eq('id', user.id).single()
      if (!profile?.org_id) { setLoading(false); return }
      setOrgId(profile.org_id)
      setCurrentUserId(user.id)
      setCurrentOrgRole(profile.org_role)

      const [{ data: rolesData }, { data: membersData }, { data: laborRatesData }] = await Promise.all([
        supabase.from('org_roles').select('*').eq('org_id', profile.org_id).order('created_at'),
        supabase.from('profiles')
          .select('id, full_name, email, org_role, org_role_id, permission_overrides, created_at, job_title, phone, labor_role, deactivated_at, org_roles(id, name, is_admin)')
          .eq('org_id', profile.org_id)
          .order('created_at'),
        supabase.from('labor_rates').select('role').eq('org_id', profile.org_id).order('sort_order'),
      ])

      let finalRoles = rolesData || []

      // Seed default role templates if this org has no roles yet
      if (finalRoles.length === 0) {
        const toInsert = DEFAULT_ROLE_TEMPLATES.map(t => ({ ...t, org_id: profile.org_id }))
        const { data: seeded } = await supabase.from('org_roles').insert(toInsert).select()
        finalRoles = seeded || []
      }

      setRoles(finalRoles)
      setMembers(membersData || [])
      setLaborRates((laborRatesData || []).map(r => r.role).filter(Boolean))
      setLoading(false)
    }
    load()
  }, [])

  const handleInvite = async () => {
    if (!inviteForm.email || !inviteForm.full_name) { setInviteError('Name and email are required'); return }
    setInviting(true); setInviteError(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/invite-team-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ email: inviteForm.email, fullName: inviteForm.full_name, orgId, orgRole: inviteForm.org_role, orgRoleId: inviteForm.org_role_id || null })
      })
      const result = await res.json()
      if (result.error) { setInviteError(result.error); return }
      if (inviteForm.org_role_id) {
        await supabase.from('profiles')
          .update({ org_role_id: inviteForm.org_role_id })
          .eq('email', inviteForm.email.trim().toLowerCase())
          .eq('org_id', orgId)
      }
      setInviteSuccess(`Invite sent to ${inviteForm.email}`)
      setInviteForm({ email: '', full_name: '', org_role: 'rep', org_role_id: '' })
      setShowInvite(false)
    } catch (err) {
      setInviteError('Failed: ' + (err?.message || String(err)))
    } finally {
      setInviting(false)
    }
  }

  const handleRoleSaved = (savedRole) => {
    setRoles(prev => {
      const idx = prev.findIndex(r => r.id === savedRole.id)
      return idx >= 0 ? prev.map(r => r.id === savedRole.id ? savedRole : r) : [...prev, savedRole]
    })
    setEditRole(null)
  }

  const handleRemoveMember = async (memberId, reactivate = false) => {
    if (!confirm(reactivate
      ? 'Reactivate this team member? They will be able to sign in again.'
      : 'Remove this team member? They lose access immediately. Their proposals, jobs and history are kept, and you can reactivate them later.')) return
    setRemovingId(memberId)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/remove-team-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ userId: memberId, reactivate }),
      })
      const json = await res.json()
      if (!res.ok || json.error) throw new Error(json.error || 'Failed to update member')
      const at = reactivate ? null : new Date().toISOString()
      setMembers(prev => prev.map(m => m.id === memberId ? { ...m, deactivated_at: at } : m))
    } catch (err) {
      alert('Error: ' + err.message)
    } finally {
      setRemovingId(null)
    }
  }

  const handleDeleteRole = async (roleId) => {
    const inUse = members.some(m => m.org_role_id === roleId)
    if (inUse) { alert('This role is assigned to one or more members. Remove it from all members first.'); return }
    if (!confirm('Delete this role?')) return
    setDeletingRoleId(roleId)
    await supabase.from('org_roles').delete().eq('id', roleId)
    setRoles(prev => prev.filter(r => r.id !== roleId))
    setDeletingRoleId(null)
  }

  const handleMemberSaved = (savedMember) => {
    setMembers(prev => prev.map(m => m.id === savedMember.id ? savedMember : m))
    setEditMember(null)
  }

  const activeMembers = members.filter(m => !m.deactivated_at)
  const deactivatedMembers = members.filter(m => m.deactivated_at)
  const roleMemberCount = (roleId) => activeMembers.filter(m => m.org_role_id === roleId).length

  const inputClass = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  if (loading) return (
    <div className="flex items-center justify-center py-16">
      <svg className="w-5 h-5 animate-spin text-fp-brand" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
      </svg>
    </div>
  )

  return (
    <div className="space-y-6">
      {/* Modals */}
      {editRole !== null && (
        <RoleModal
          role={editRole?.id ? editRole : null}
          orgId={orgId}
          onSave={handleRoleSaved}
          onClose={() => setEditRole(null)}
        />
      )}
      {editMember !== null && (
        <MemberModal
          member={editMember}
          roles={roles}
          laborRates={laborRates}
          onSave={handleMemberSaved}
          onClose={() => setEditMember(null)}
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-fp-text font-bold text-lg">Team & Permissions</h3>
          <p className="text-fp-muted text-sm mt-0.5">Manage roles, members, and what each person can access.</p>
        </div>
        <button onClick={() => setShowInvite(s => !s)}
          className="flex items-center gap-2 px-4 py-2 bg-fp-brand text-white text-sm font-semibold rounded-lg hover:bg-[#b5571f] transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4"/>
          </svg>
          Invite Member
        </button>
      </div>

      {/* Invite form */}
      {showInvite && (
        <div className="bg-fp-card border border-fp-border rounded-xl p-5 space-y-3">
          <h4 className="text-fp-text font-semibold text-sm">Invite Team Member</h4>
          {inviteError && <p className="text-red-400 text-xs">{inviteError}</p>}
          {inviteSuccess && <p className="text-green-400 text-xs">{inviteSuccess}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-fp-muted text-xs mb-1 block">Full Name</label>
              <input type="text" value={inviteForm.full_name} onChange={e => setInviteForm(p => ({ ...p, full_name: e.target.value }))}
                placeholder="Jane Smith" className={inputClass} />
            </div>
            <div>
              <label className="text-fp-muted text-xs mb-1 block">Email</label>
              <input type="email" value={inviteForm.email} onChange={e => setInviteForm(p => ({ ...p, email: e.target.value }))}
                placeholder="jane@company.com" className={inputClass} />
            </div>
          </div>
          {!featureDesignerOnly && (
            <>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">System Role</label>
                <select value={inviteForm.org_role} onChange={e => setInviteForm(p => ({ ...p, org_role: e.target.value }))} className={inputClass}>
                  <option value="rep">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <p className="text-fp-muted text-xs mt-1">Admins bypass all permission checks and can manage team settings.</p>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Assigned Role (optional)</label>
                <select value={inviteForm.org_role_id} onChange={e => setInviteForm(p => ({ ...p, org_role_id: e.target.value }))} className={inputClass}>
                  <option value="">No custom role (full access)</option>
                  {roles.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                {inviteForm.org_role_id && (() => {
                  const role = roles.find(r => r.id === inviteForm.org_role_id)
                  return role?.description ? <p className="text-fp-muted text-xs mt-1">{role.description}</p> : null
                })()}
              </div>
            </>
          )}
          <div className="flex gap-2">
            <button onClick={() => setShowInvite(false)} className="flex-1 py-2 text-sm border border-fp-border text-fp-muted rounded-lg hover:text-fp-text transition-colors">Cancel</button>
            <button onClick={handleInvite} disabled={inviting}
              className="flex-1 py-2 text-sm font-semibold bg-fp-brand text-white rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
              {inviting ? 'Sending...' : 'Send Invite'}
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-fp-border">
        {[['members', 'Members'], ['roles', 'Roles']].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
              tab === key ? 'border-fp-brand text-fp-brand' : 'border-transparent text-fp-muted hover:text-fp-text'
            }`}>
            {label}
            {key === 'members' && <span className="ml-1.5 text-xs text-fp-muted">({activeMembers.length})</span>}
            {key === 'roles' && <span className="ml-1.5 text-xs text-fp-muted">({roles.length})</span>}
          </button>
        ))}
      </div>

      {/* Members tab */}
      {tab === 'members' && (
        <div className="bg-fp-card border border-fp-border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-fp-border bg-fp-inset">
                <th className="text-left px-4 py-2.5 font-medium text-fp-muted">Name</th>
                <th className="text-left px-4 py-2.5 font-medium text-fp-muted hidden md:table-cell">Email</th>
                <th className="text-left px-4 py-2.5 font-medium text-fp-muted">Role</th>
                <th className="text-left px-4 py-2.5 font-medium text-fp-muted hidden sm:table-cell">Joined</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-fp-border/50">
              {activeMembers.map(m => {
                const overrideCount = Object.keys(m.permission_overrides || {}).length
                return (
                  <tr key={m.id} className="hover:bg-fp-inset/50">
                    <td className="px-4 py-2.5">
                      <p className="text-fp-text font-medium text-sm">{m.full_name || '—'}</p>
                      {m.job_title && <p className="text-fp-muted text-xs">{m.job_title}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-fp-muted text-xs hidden md:table-cell">{m.email}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-1">
                        {m.org_role === 'admin' && !m.org_roles && (
                          <span className="text-fp-brand text-xs font-medium">Admin</span>
                        )}
                        {m.org_roles ? (
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium w-fit ${m.org_roles.is_admin ? 'bg-fp-brand/20 text-fp-brand' : 'bg-fp-inset text-fp-muted border border-fp-border'}`}>
                            {m.org_roles.name}
                          </span>
                        ) : m.org_role !== 'admin' ? (
                          <span className="text-fp-muted text-xs">No role</span>
                        ) : null}
                        {overrideCount > 0 && (
                          <span className="text-xs text-yellow-400">{overrideCount} override{overrideCount !== 1 ? 's' : ''}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-fp-muted text-xs hidden sm:table-cell">{m.created_at ? new Date(m.created_at).toLocaleDateString() : '—'}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <button onClick={() => setEditMember(m)}
                          className="text-fp-muted hover:text-fp-brand text-xs transition-colors font-medium whitespace-nowrap">
                          Edit
                        </button>
                        {currentOrgRole === 'admin' && m.id !== currentUserId && m.org_role !== 'admin' && !m.org_roles?.is_admin && (
                          <button
                            onClick={() => handleRemoveMember(m.id)}
                            disabled={removingId === m.id}
                            className="text-red-500/50 hover:text-red-400 text-xs transition-colors font-medium whitespace-nowrap disabled:opacity-50"
                          >
                            {removingId === m.id ? '...' : 'Remove'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {deactivatedMembers.length > 0 && (
            <div className="border-t border-fp-border px-4 py-3">
              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Deactivated ({deactivatedMembers.length})</p>
              <ul className="space-y-1.5">
                {deactivatedMembers.map(m => (
                  <li key={m.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-fp-muted truncate">{m.full_name || m.email}<span className="text-xs"> · since {new Date(m.deactivated_at).toLocaleDateString()}</span></span>
                    {currentOrgRole === 'admin' && (
                      <button onClick={() => handleRemoveMember(m.id, true)} disabled={removingId === m.id}
                        className="text-fp-muted hover:text-fp-brand text-xs font-medium whitespace-nowrap disabled:opacity-50">
                        {removingId === m.id ? '...' : 'Reactivate'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Roles tab */}
      {tab === 'roles' && (
        <div className="space-y-3">
          <button onClick={() => setEditRole({})}
            className="w-full py-3 border border-dashed border-fp-border rounded-xl text-fp-muted hover:text-fp-text hover:border-fp-brand text-sm transition-colors">
            + Create New Role
          </button>

          {roles.length === 0 && (
            <div className="text-center py-12 text-fp-muted text-sm">
              No custom roles yet. Create one to define permission templates for your team.
            </div>
          )}

          {roles.map(role => {
            const memberCount = roleMemberCount(role.id)
            const areaCount = PERMISSION_AREAS.length
            const noneCount = role.is_admin ? 0 : PERMISSION_AREAS.filter(a => (role.permissions?.[a.key] ?? effectiveDefault(role.base_role, a.key)) === 'none').length
            const readCount = role.is_admin ? 0 : PERMISSION_AREAS.filter(a => (role.permissions?.[a.key] ?? effectiveDefault(role.base_role, a.key)) === 'read').length
            return (
              <div key={role.id} className="bg-fp-card border border-fp-border rounded-xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-fp-text font-semibold text-sm">{role.name}</h4>
                      {role.is_admin && (
                        <span className="text-xs bg-fp-brand/20 text-fp-brand px-2 py-0.5 rounded-full">Admin</span>
                      )}
                      <span className="text-xs bg-fp-inset text-fp-muted px-2 py-0.5 rounded-full border border-fp-border capitalize">
                        Nav: {role.base_role?.replace('_', ' ') || 'rep'}
                      </span>
                    </div>
                    {role.description && <p className="text-fp-muted text-xs mt-0.5">{role.description}</p>}
                    <div className="flex items-center gap-3 mt-2 text-xs text-fp-muted">
                      <span>{memberCount} member{memberCount !== 1 ? 's' : ''}</span>
                      {!role.is_admin && (
                        <>
                          {noneCount > 0 && <span className="text-red-400">{noneCount} hidden</span>}
                          {readCount > 0 && <span className="text-blue-400">{readCount} view-only</span>}
                          {noneCount === 0 && readCount === 0 && <span className="text-green-400">Full access</span>}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={() => setEditRole(role)}
                      className="px-3 py-1.5 text-xs border border-fp-border text-fp-muted rounded-lg hover:text-fp-text transition-colors">
                      Edit
                    </button>
                    <button
                      onClick={() => handleDeleteRole(role.id)}
                      disabled={deletingRoleId === role.id}
                      className="px-3 py-1.5 text-xs border border-red-500/30 text-red-400 rounded-lg hover:bg-red-500/10 transition-colors disabled:opacity-40">
                      {deletingRoleId === role.id ? '...' : 'Delete'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!featureDesignerOnly && <DealTeamRolesSection orgId={orgId} />}
    </div>
  )
}
