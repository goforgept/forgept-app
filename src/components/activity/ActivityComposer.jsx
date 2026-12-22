import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import ActivityIcon from './ActivityIcon'
import { LOG_TYPES, OUTCOMES, splitText, toLocalInput, ymd } from './activityTypes'

const FOLLOW_UPS = [
  { key: 'none', label: 'None' },
  { key: '1', label: 'Tomorrow', days: 1 },
  { key: '3', label: '3 days', days: 3 },
  { key: '7', label: '1 week', days: 7 },
  { key: 'custom', label: 'Pick date' },
]

const chip = (active) =>
  `px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
    active ? 'border-fp-brand bg-fp-brand/10 text-fp-brand' : 'border-fp-border text-fp-muted hover:text-fp-text hover:border-fp-muted'
  }`

const field = 'bg-fp-card text-fp-text border border-fp-border rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-fp-brand'

const blank = (proposalId) => ({
  type: 'note', text: '', outcome: null, when: null, contactId: '', proposalId: proposalId || '',
  followUp: 'none', followUpDate: '',
})

// One logging form for every place activity is logged.
// - clientId / proposalId: fixed context (client or proposal page)
// - searchClients: let the user pick the client (Sales KPI "log for a rep")
// - userId: who the activity is credited to; createdBy: who is logging it
export default function ActivityComposer({
  orgId, userId, createdBy, clientId, proposalId, contacts = [], proposals = [],
  searchClients = false, onSaved, onCancel, autoFocus = false,
}) {
  const [form, setForm] = useState(() => blank(proposalId))
  const [expanded, setExpanded] = useState(autoFocus)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const textRef = useRef(null)
  const [openedAt] = useState(() => Date.now())

  // Client search (only when no fixed client)
  const [clientQuery, setClientQuery] = useState('')
  const [pickedClient, setPickedClient] = useState(null)
  const [suggestions, setSuggestions] = useState([])
  const [pickedContacts, setPickedContacts] = useState([])
  const [pickedProposals, setPickedProposals] = useState([])

  useEffect(() => { if (autoFocus) textRef.current?.focus() }, [autoFocus])

  const set = (patch) => setForm(f => ({ ...f, ...patch }))
  const effectiveClientId = clientId || pickedClient?.id || null
  const contactOptions = (searchClients ? pickedContacts : contacts).filter(c => c.id)
  const proposalOptions = (searchClients ? pickedProposals : proposals)
    .filter(p => p.status !== 'Lost' && p.is_current_revision !== false)
  const typeMeta = LOG_TYPES.find(t => t.value === form.type)
  const outcomes = OUTCOMES[form.type] || []

  const runSearch = async (query) => {
    if (!query || query.length < 2) { setSuggestions([]); return }
    const q = `%${query}%`
    const [{ data: byCompany }, { data: byContact }] = await Promise.all([
      supabase.from('clients').select('id, company, client_name').eq('org_id', orgId)
        .or(`company.ilike.${q},client_name.ilike.${q}`).limit(5),
      supabase.from('client_contacts').select('id, full_name, client_id, clients(id, company, client_name)')
        .eq('org_id', orgId).ilike('full_name', q).limit(5),
    ])
    const viaContact = (byContact || []).filter(ct => ct.clients)
      .map(ct => ({ ...ct.clients, _matchedContact: ct.full_name }))
    const seen = new Set((byCompany || []).map(c => c.id))
    setSuggestions([...(byCompany || []), ...viaContact.filter(c => !seen.has(c.id))].slice(0, 6))
  }

  const pickClient = async (c) => {
    setPickedClient(c)
    setClientQuery(c.company)
    setSuggestions([])
    set({ contactId: '', proposalId: '' })
    const [{ data: props }, { data: cts }] = await Promise.all([
      supabase.from('proposals').select('id, proposal_name, status, is_current_revision')
        .eq('org_id', orgId).eq('client_id', c.id).not('status', 'in', '("Won","Lost")')
        .order('created_at', { ascending: false }).limit(8),
      supabase.from('client_contacts').select('id, full_name, title')
        .eq('org_id', orgId).eq('client_id', c.id).order('is_primary', { ascending: false }).limit(10),
    ])
    setPickedProposals(props || [])
    setPickedContacts(cts || [])
  }

  const followUpDue = () => {
    const opt = FOLLOW_UPS.find(f => f.key === form.followUp)
    if (!opt || opt.key === 'none') return null
    if (opt.key === 'custom') return form.followUpDate || null
    const d = new Date(); d.setDate(d.getDate() + opt.days)
    return ymd(d)
  }

  const reset = () => {
    setForm(blank(proposalId))
    setExpanded(autoFocus)
    setError('')
    if (searchClients) { setPickedClient(null); setClientQuery(''); setPickedContacts([]); setPickedProposals([]) }
  }

  const save = async () => {
    const { title, body } = splitText(form.text)
    if (!title || saving) return
    if (form.when && new Date(form.when) > new Date()) { setError('"When" can’t be in the future. Use a follow-up for upcoming work.'); return }
    setSaving(true)
    setError('')

    const { error: insertError } = await supabase.from('activities').insert({
      org_id: orgId,
      user_id: userId,
      client_id: effectiveClientId,
      proposal_id: form.proposalId || proposalId || null,
      contact_id: form.contactId || null,
      type: form.type,
      title,
      body,
      outcome: form.outcome,
      occurred_at: form.when ? new Date(form.when).toISOString() : new Date().toISOString(),
    })
    if (insertError) {
      setError('Couldn’t save this activity. Check your connection and try again.')
      setSaving(false)
      return
    }

    const due = followUpDue()
    let followUpFailed = false
    if (due) {
      const { error: taskError } = await supabase.from('tasks').insert({
        org_id: orgId,
        title: `Follow up: ${title}`,
        due_date: due,
        priority: 'normal',
        assigned_to: userId,
        created_by: createdBy || userId,
        client_id: effectiveClientId,
        proposal_id: form.proposalId || proposalId || null,
        completed: false,
      })
      followUpFailed = !!taskError
    }

    setSaving(false)
    reset()
    onSaved?.({ followUpFailed })
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() }
    if (e.key === 'Escape' && !form.text) { setExpanded(false); textRef.current?.blur() }
  }

  const canSave = !!form.text.trim() && !saving && (form.followUp !== 'custom' || form.followUpDate)

  return (
    <div className="rounded-xl border border-fp-border bg-fp-inset/60 focus-within:border-fp-muted transition-colors">
      {/* Type tabs */}
      <div className="flex items-center gap-1 px-2 pt-2" role="tablist" aria-label="Activity type">
        {LOG_TYPES.map(t => {
          const active = form.type === t.value
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => { set({ type: t.value, outcome: null }); setExpanded(true); textRef.current?.focus() }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                active ? 'bg-fp-card text-fp-text shadow-sm' : 'text-fp-muted hover:text-fp-text'
              }`}
            >
              <span className={active ? t.tone.split(' ')[0] : ''}><ActivityIcon name={t.value} className="w-3.5 h-3.5" /></span>
              {t.label}
            </button>
          )
        })}
      </div>

      <div className="p-3 space-y-3">
        {searchClients && (
          <div className="relative">
            <input
              id="activity-client-search"
              type="text"
              value={clientQuery}
              onChange={e => { const v = e.target.value; setClientQuery(v); setPickedClient(null); setPickedContacts([]); setPickedProposals([]); runSearch(v) }}
              onBlur={() => setTimeout(() => setSuggestions([]), 150)}
              placeholder="Client (optional): search by company or contact"
              style={{ fontSize: '16px' }}
              className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
            />
            {suggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 bg-fp-card border border-fp-border rounded-lg mt-1 z-20 shadow-lg overflow-hidden">
                {suggestions.map(c => (
                  <button key={c.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => pickClient(c)}
                    className="w-full text-left px-3 py-2 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                    {c.company}
                    {c._matchedContact && <span className="text-fp-muted text-xs ml-2">· {c._matchedContact}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <textarea
          id="activity-text"
          ref={textRef}
          value={form.text}
          onChange={e => set({ text: e.target.value })}
          onFocus={() => setExpanded(true)}
          onKeyDown={onKeyDown}
          placeholder={typeMeta.placeholder}
          rows={expanded ? 3 : 1}
          style={{ fontSize: '16px' }}
          className="w-full bg-transparent text-fp-text placeholder:text-fp-muted text-sm leading-relaxed resize-none focus:outline-none"
        />

        {expanded && (
          <>
            {outcomes.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-fp-muted text-xs w-16 shrink-0">Outcome</span>
                {outcomes.map(o => (
                  <button key={o.value} type="button" onClick={() => set({ outcome: form.outcome === o.value ? null : o.value })} className={chip(form.outcome === o.value)}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-fp-muted text-xs w-16 shrink-0">When</span>
              <button type="button" onClick={() => set({ when: null })} className={chip(!form.when)}>Just now</button>
              {form.when === null ? (
                <button type="button" onClick={() => set({ when: toLocalInput(new Date().getTime() - 3600000) })} className={chip(false)}>Earlier…</button>
              ) : (
                <input
                  id="activity-when"
                  type="datetime-local"
                  value={form.when}
                 
                  onChange={e => set({ when: e.target.value || null })}
                  className={field}
                />
              )}
            </div>

            {(contactOptions.length > 0 || (proposalOptions.length > 0 && !proposalId)) && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-fp-muted text-xs w-16 shrink-0">With</span>
                {contactOptions.length > 0 && (
                  <select id="activity-contact" value={form.contactId} onChange={e => set({ contactId: e.target.value })} className={field}>
                    <option value="">No contact</option>
                    {contactOptions.map(c => <option key={c.id} value={c.id}>{c.full_name}{c.title ? `, ${c.title}` : ''}</option>)}
                  </select>
                )}
                {proposalOptions.length > 0 && !proposalId && (
                  <select id="activity-proposal" value={form.proposalId} onChange={e => set({ proposalId: e.target.value })} className={`${field} max-w-[16rem]`}>
                    <option value="">No proposal</option>
                    {proposalOptions.map(p => <option key={p.id} value={p.id}>{p.proposal_name}{p.status ? ` (${p.status})` : ''}</option>)}
                  </select>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-fp-muted text-xs w-16 shrink-0">Follow up</span>
              {FOLLOW_UPS.map(f => (
                <button key={f.key} type="button" onClick={() => set({ followUp: f.key })} className={chip(form.followUp === f.key)}>{f.label}</button>
              ))}
              {form.followUp === 'custom' && (
                <input id="activity-followup-date" type="date" value={form.followUpDate} min={ymd(openedAt)}
                  onChange={e => set({ followUpDate: e.target.value })} className={field} />
              )}
            </div>

            {error && <p className="text-red-500 text-xs" role="alert">{error}</p>}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-fp-muted text-[11px] hidden sm:inline">First line becomes the title · ⌘/Ctrl + Enter to save</span>
              <div className="flex items-center gap-2 ml-auto">
                <button type="button" onClick={() => { reset(); onCancel?.() }} className="text-fp-muted hover:text-fp-text text-xs font-medium px-3 py-1.5">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={!canSave}
                  className="bg-fp-brand text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-40"
                >
                  {saving ? 'Saving…' : `Log ${typeMeta.label.toLowerCase()}`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
