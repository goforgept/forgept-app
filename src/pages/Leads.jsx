import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import Sidebar from '../components/Sidebar'
import ConvertLeadModal from '../components/leads/ConvertLeadModal'
import { LEAD_STATUSES, OPEN_STATUSES, LEAD_SOURCES, statusOf, emptyLead, isOrgAdmin, canEditLead, leadRow } from '../lib/leads'

const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) } catch { return '' } }
const fmtMoney = (v) => (v || v === 0) && Number(v) ? `$${Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : ''

export default function Leads(sidebarProps) {
  const navigate = useNavigate()
  const { profile, features } = useProfile()
  const { can } = usePermissions()
  const orgId = profile?.org_id
  const admin = isOrgAdmin(profile)

  const [leads, setLeads] = useState([])
  const [team, setTeam] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [view, setView] = useState('open') // open | unqualified | converted | all
  const [owner, setOwner] = useState('all') // all | mine | unassigned | <profile id>
  const [search, setSearch] = useState('')

  const [panel, setPanel] = useState(null) // null | 'new' | lead
  const [form, setForm] = useState(emptyLead)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [converting, setConverting] = useState(null)

  const load = useCallback(async () => {
    if (!orgId) return
    const [{ data, error: lErr }, { data: people }] = await Promise.all([
      supabase.from('leads').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(2000),
      supabase.from('profiles').select('id, full_name').eq('org_id', orgId).order('full_name'),
    ])
    if (lErr) setLoadError('Could not load leads.')
    else { setLoadError(null); setLeads(data || []) }
    setTeam(people || [])
    setLoading(false)
  }, [orgId])

  // load() only sets state after its awaits resolve
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  const nameOf = useCallback((id) => team.find(t => t.id === id)?.full_name || 'Former user', [team])

  const myId = profile?.id
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return leads.filter(l => {
      if (view === 'open' && !OPEN_STATUSES.includes(l.status)) return false
      if (view === 'unqualified' && l.status !== 'unqualified') return false
      if (view === 'converted' && l.status !== 'converted') return false
      if (owner === 'mine' && l.owner_id !== myId) return false
      if (owner === 'unassigned' && l.owner_id) return false
      if (!['all', 'mine', 'unassigned'].includes(owner) && l.owner_id !== owner) return false
      if (q && ![l.full_name, l.company, l.email, l.phone, l.source].some(v => (v || '').toLowerCase().includes(q))) return false
      return true
    })
  }, [leads, view, owner, search, myId])

  const counts = useMemo(() => ({
    open: leads.filter(l => OPEN_STATUSES.includes(l.status)).length,
    unqualified: leads.filter(l => l.status === 'unqualified').length,
    converted: leads.filter(l => l.status === 'converted').length,
    all: leads.length,
    unassigned: leads.filter(l => !l.owner_id && OPEN_STATUSES.includes(l.status)).length,
  }), [leads])

  const openNew = () => { setForm({ ...emptyLead, owner_id: profile?.id || null }); setError(null); setPanel('new') }
  const openLead = (l) => {
    setForm({ ...emptyLead, ...l, est_value: l.est_value ?? '', notes: l.notes || '', company: l.company || '', title: l.title || '', email: l.email || '', phone: l.phone || '', source: l.source || '' })
    setError(null)
    setPanel(l)
  }

  const editable = panel === 'new' || canEditLead(panel, profile)
  const converted = panel && panel !== 'new' && panel.status === 'converted'

  // Writes the form; returns true on success. Used by Save and before Convert.
  const persist = async () => {
    const row = leadRow(form)
    if (!row.full_name) { setError('Name is required.'); return false }
    if (!admin && row.owner_id && row.owner_id !== profile?.id) row.owner_id = panel === 'new' ? profile?.id : panel.owner_id
    setSaving(true)
    setError(null)
    const res = panel === 'new'
      ? await supabase.from('leads').insert({ ...row, org_id: orgId, created_by: profile.id })
      : await supabase.from('leads').update(row).eq('id', panel.id)
    setSaving(false)
    if (res.error) { setError('Could not save the lead. ' + res.error.message); return false }
    return true
  }

  const save = async () => { if (await persist()) { setPanel(null); load() } }

  const startConvert = async () => {
    if (await persist()) setConverting({ ...panel, ...leadRow(form), owner_id: panel.owner_id })
  }

  const claim = async (l) => {
    const { error: cErr } = await supabase.from('leads').update({ owner_id: profile.id }).eq('id', l.id).is('owner_id', null)
    if (cErr) { setError('Could not claim this lead.'); return }
    setForm(f => ({ ...f, owner_id: profile.id }))
    setPanel(p => (p && p !== 'new' ? { ...p, owner_id: profile.id } : p))
    load()
  }

  const remove = async () => {
    if (!window.confirm('Delete this lead? This cannot be undone.')) return
    const { error: dErr } = await supabase.from('leads').delete().eq('id', panel.id)
    if (dErr) { setError('Could not delete the lead.'); return }
    setPanel(null)
    load()
  }

  const inputClass = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand disabled:opacity-60'
  const tab = (id, label, n) => (
    <button key={id} type="button" onClick={() => setView(id)}
      className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${view === id ? 'bg-[#C8622A] text-white' : 'text-fp-muted hover:text-fp-text'}`}>
      {label} <span className={view === id ? 'text-white/80' : 'text-fp-muted'}>{n}</span>
    </button>
  )
  const field = (key, label, props = {}) => (
    <div>
      <label className="text-fp-muted text-xs mb-1 block">{label}</label>
      <input value={form[key] ?? ''} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} disabled={!editable || converted} className={inputClass} {...props} />
    </div>
  )

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar {...sidebarProps} />
    <div className="flex-1 min-w-0 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-fp-text text-2xl font-bold">Leads</h1>
          <p className="text-fp-muted text-sm">Prospects that aren't deals yet. Convert one to create the client and start a proposal.</p>
        </div>
        <button type="button" onClick={openNew} className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f]">+ New Lead</button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex flex-wrap gap-1 bg-fp-card border border-fp-border rounded-xl p-1">
          {tab('open', 'Open', counts.open)}
          {tab('unqualified', 'Unqualified', counts.unqualified)}
          {tab('converted', 'Converted', counts.converted)}
          {tab('all', 'All', counts.all)}
        </div>
        <select value={owner} onChange={e => setOwner(e.target.value)} aria-label="Owner"
          className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm">
          <option value="all">Everyone</option>
          <option value="mine">My leads</option>
          <option value="unassigned">Unassigned{counts.unassigned ? ` (${counts.unassigned} open)` : ''}</option>
          {admin && team.map(t => <option key={t.id} value={t.id}>{t.full_name || 'Unnamed'}</option>)}
        </select>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, company, email..." aria-label="Search leads"
          className="flex-1 min-w-[180px] bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
      </div>

      <div className="bg-fp-card border border-fp-border rounded-xl overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-fp-muted text-xs uppercase tracking-wide border-b border-fp-border">
              <th className="text-left font-medium px-4 py-3">Name</th>
              <th className="text-left font-medium px-4 py-3">Company</th>
              <th className="text-left font-medium px-4 py-3">Source</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3">Owner</th>
              <th className="text-right font-medium px-4 py-3">Est. value</th>
              <th className="text-right font-medium px-4 py-3">Added</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={7} className="px-4 py-8 text-center text-fp-muted">Loading leads...</td></tr>}
            {loadError && <tr><td colSpan={7} className="px-4 py-8 text-center text-red-400">{loadError}</td></tr>}
            {!loading && !loadError && shown.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-fp-muted">
                {leads.length === 0 ? 'No leads yet. Add one with + New Lead.' : 'No leads match these filters.'}
              </td></tr>
            )}
            {shown.map(l => {
              const st = statusOf(l.status)
              return (
                <tr key={l.id} onClick={() => openLead(l)} className="border-b border-fp-border last:border-0 hover:bg-fp-inset/50 cursor-pointer">
                  <td className="px-4 py-3">
                    <p className="text-fp-text font-medium">{l.full_name}</p>
                    {(l.email || l.phone) && <p className="text-fp-muted text-xs">{[l.email, l.phone].filter(Boolean).join(' · ')}</p>}
                  </td>
                  <td className="px-4 py-3 text-fp-muted">{l.company}</td>
                  <td className="px-4 py-3 text-fp-muted">{l.source}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fp-text">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: st.color }} />{st.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-fp-muted">{l.owner_id ? nameOf(l.owner_id) : <span className="text-[#C8622A]">Unassigned</span>}</td>
                  <td className="px-4 py-3 text-right text-fp-text tabular-nums">{fmtMoney(l.est_value)}</td>
                  <td className="px-4 py-3 text-right text-fp-muted tabular-nums">{fmtDate(l.created_at)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {panel && (
        <>
          <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setPanel(null)} />
          <div className="fixed right-0 top-0 h-full w-full max-w-md bg-fp-card z-50 shadow-2xl flex flex-col border-l border-fp-border">
            <div className="flex items-center justify-between px-6 py-5 border-b border-fp-border flex-shrink-0">
              <div className="min-w-0">
                <p className="text-fp-text font-bold truncate">{panel === 'new' ? 'New Lead' : (form.full_name || 'Lead')}</p>
                {panel !== 'new' && <p className="text-fp-muted text-xs">Added {fmtDate(panel.created_at)}</p>}
              </div>
              <button type="button" onClick={() => setPanel(null)} className="text-fp-muted hover:text-fp-text text-xl leading-none" aria-label="Close">×</button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {converted && (
                <div className="border border-[#C8622A]/40 bg-[#C8622A]/5 rounded-lg p-3 text-sm">
                  <p className="text-fp-text">Converted {fmtDate(panel.converted_at)}.</p>
                  <div className="flex flex-wrap gap-3 mt-1">
                    {panel.converted_client_id && <button type="button" onClick={() => navigate(`/client/${panel.converted_client_id}`)} className="text-[#C8622A] text-xs hover:underline">Open client →</button>}
                    {panel.converted_proposal_id && <button type="button" onClick={() => navigate(`/proposal/${panel.converted_proposal_id}`)} className="text-[#C8622A] text-xs hover:underline">Open proposal →</button>}
                  </div>
                </div>
              )}
              {panel !== 'new' && !editable && (
                <p className="text-fp-muted text-xs">Owned by {nameOf(panel.owner_id)}. Only the owner or an admin can edit it.</p>
              )}

              {field('full_name', 'Name *', { placeholder: 'Jane Smith' })}
              {field('company', 'Company', { placeholder: 'Optional until you convert' })}
              {field('title', 'Title / Role')}
              {field('email', 'Email', { type: 'email' })}
              {field('phone', 'Phone')}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Source</label>
                  <select value={form.source || ''} onChange={e => setForm(f => ({ ...f, source: e.target.value }))} disabled={!editable || converted} className={inputClass}>
                    <option value="">Not set</option>
                    {LEAD_SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Status</label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} disabled={!editable || converted} className={inputClass}>
                    {LEAD_STATUSES.filter(s => s.id !== 'converted' || converted).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
              </div>

              {field('est_value', 'Estimated value ($)', { inputMode: 'decimal', placeholder: '0' })}

              <div>
                <label className="text-fp-muted text-xs mb-1 block">Owner</label>
                {admin ? (
                  <select value={form.owner_id || ''} onChange={e => setForm(f => ({ ...f, owner_id: e.target.value || null }))} disabled={converted} className={inputClass}>
                    <option value="">Unassigned</option>
                    {team.map(t => <option key={t.id} value={t.id}>{t.full_name || 'Unnamed'}</option>)}
                  </select>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-fp-text text-sm">{form.owner_id ? nameOf(form.owner_id) : 'Unassigned'}</p>
                    {panel !== 'new' && !panel.owner_id && !converted && (
                      <button type="button" onClick={() => claim(panel)} className="text-[#C8622A] text-xs font-semibold hover:underline">Claim this lead</button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="text-fp-muted text-xs mb-1 block">Notes</label>
                <textarea value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={5} maxLength={20000}
                  disabled={!editable || converted} placeholder="What they need, how they found you, next step..." className={`${inputClass} resize-y`} />
              </div>

              {error && <p className="text-red-400 text-sm">{error}</p>}
            </div>

            <div className="px-6 py-4 border-t border-fp-border flex flex-wrap items-center gap-2 flex-shrink-0">
              {editable && !converted && (
                <button type="button" onClick={save} disabled={saving || !form.full_name.trim()}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] disabled:opacity-50">
                  {saving ? 'Saving...' : panel === 'new' ? 'Add Lead' : 'Save'}
                </button>
              )}
              {panel !== 'new' && editable && !converted && can('clients') && (
                <button type="button" onClick={startConvert} disabled={saving}
                  className="px-4 py-2 text-sm font-semibold rounded-lg border border-[#C8622A] text-[#C8622A] hover:bg-[#C8622A]/10">
                  Convert
                </button>
              )}
              {panel !== 'new' && (admin || panel.owner_id === profile?.id) && (
                <button type="button" onClick={remove} className="ml-auto text-fp-muted hover:text-red-400 text-sm">Delete</button>
              )}
            </div>
          </div>
        </>
      )}

      {converting && (
        <ConvertLeadModal
          lead={converting}
          orgId={orgId}
          userId={profile?.id}
          canCreateProposal={!!features?.proposals && can('proposals')}
          onClose={() => setConverting(null)}
          onConverted={() => { setConverting(null); setPanel(null); load() }}
        />
      )}
    </div>
    </div>
  )
}
