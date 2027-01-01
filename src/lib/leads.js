// Leads: lightweight prospects kept out of the pipeline until converted to a client (+ optional proposal).
export const LEAD_STATUSES = [
  { id: 'new', label: 'New', color: '#3B82F6' },
  { id: 'contacted', label: 'Contacted', color: '#A78BFA' },
  { id: 'qualified', label: 'Qualified', color: '#22C55E' },
  { id: 'unqualified', label: 'Unqualified', color: '#8A9AB0' },
  { id: 'converted', label: 'Converted', color: '#C8622A' },
]
export const OPEN_STATUSES = ['new', 'contacted', 'qualified']
export const LEAD_SOURCES = ['Website', 'Referral', 'Cold call', 'Email', 'Trade show', 'Social media', 'Existing client', 'Partner', 'Other']

export const statusOf = (id) => LEAD_STATUSES.find(s => s.id === id) || LEAD_STATUSES[0]

export const emptyLead = {
  full_name: '', company: '', title: '', email: '', phone: '', source: '', status: 'new', est_value: '', notes: '', owner_id: null,
}

export const isOrgAdmin = (profile) =>
  profile?.role === 'admin' || profile?.org_role === 'admin' || !!profile?.org_roles?.is_admin

/** Same rule as the database: owner, admin, or anyone while the lead is unassigned. */
export const canEditLead = (lead, profile) =>
  !!lead && !!profile && (isOrgAdmin(profile) || !lead.owner_id || lead.owner_id === profile.id)

/** Columns a save may send (never org_id / created_by / conversion links). */
export function leadRow(form) {
  const t = (v, n) => (String(v ?? '').trim().slice(0, n) || null)
  const value = parseFloat(String(form.est_value ?? '').replace(/[^0-9.]/g, ''))
  return {
    full_name: String(form.full_name || '').trim().slice(0, 200),
    company: t(form.company, 200),
    title: t(form.title, 120),
    email: t(form.email, 200),
    phone: t(form.phone, 40),
    source: LEAD_SOURCES.includes(form.source) ? form.source : null,
    status: LEAD_STATUSES.some(s => s.id === form.status && s.id !== 'converted') ? form.status : 'new',
    est_value: Number.isFinite(value) ? value : null,
    notes: String(form.notes || '').slice(0, 20000),
    owner_id: form.owner_id || null,
  }
}
