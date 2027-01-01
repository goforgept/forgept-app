import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabase'
import { isMainContactRow } from '../../lib/contacts'

const FN = 'https://qxypaepvmtmkhbssedki.supabase.co/functions/v1'
const norm = (s) => (s || '').trim().toLowerCase()
const clientLabel = (c) => c.client_type === 'residential'
  ? ([c.first_name, c.last_name].filter(Boolean).join(' ') || c.client_name || 'Residential client')
  : (c.company || c.client_name || 'Unnamed client')

// Converts a lead: create a new client or link an existing one, add the lead as a contact,
// log a note on the client, mark the lead converted, then go to the client or a new proposal.
export default function ConvertLeadModal({ lead, orgId, userId, canCreateProposal, onClose, onConverted }) {
  const navigate = useNavigate()
  const [mode, setMode] = useState('new') // 'new' | 'existing'
  const [clientType, setClientType] = useState(lead.company ? 'commercial' : 'residential')
  const [company, setCompany] = useState(lead.company || '')
  const [clients, setClients] = useState([])
  const [search, setSearch] = useState('')
  const [existingId, setExistingId] = useState('')
  const [makeProposal, setMakeProposal] = useState(canCreateProposal)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    supabase.from('clients').select('id, company, client_name, client_type, first_name, last_name, email')
      .eq('org_id', orgId).is('archived_at', null).order('company', { ascending: true }).limit(5000)
      .then(({ data }) => {
        if (!alive) return
        const list = data || []
        setClients(list)
        // Suggest an existing client with the same company name
        const match = lead.company && list.find(c => norm(c.company) === norm(lead.company))
        if (match) { setMode('existing'); setExistingId(match.id) }
      })
    return () => { alive = false }
  }, [orgId, lead.company])

  const filtered = useMemo(() => {
    const q = norm(search)
    return (q ? clients.filter(c => norm(clientLabel(c)).includes(q) || norm(c.client_name).includes(q) || norm(c.email).includes(q)) : clients).slice(0, 50)
  }, [clients, search])

  const convert = async () => {
    setError(null)
    if (mode === 'new' && clientType === 'commercial' && !company.trim()) { setError('Enter the company name for the new client.'); return }
    if (mode === 'existing' && !existingId) { setError('Pick the client to link this lead to.'); return }
    setSaving(true)

    let clientId = existingId
    let createdClient = false
    const name = (lead.full_name || '').trim()

    if (mode === 'new') {
      const parts = name.split(/\s+/)
      const row = clientType === 'residential'
        ? { client_type: 'residential', first_name: parts[0] || '', last_name: parts.slice(1).join(' '), client_name: name, company: '' }
        : { client_type: 'commercial', client_name: name, company: company.trim() }
      const { data: nc, error: cErr } = await supabase.from('clients').insert({
        ...row, email: lead.email || '', phone: lead.phone || '', crm_source: lead.source || '', active: true, org_id: orgId,
      }).select('id').single()
      if (cErr || !nc) { setError('Could not create the client. ' + (cErr?.message || '')); setSaving(false); return }
      clientId = nc.id
      createdClient = true
    }

    // Add the lead as a contact unless that person is already there (or is the residential client itself)
    let contactId = null
    if (!(createdClient && clientType === 'residential')) {
      const [{ data: client }, { data: contacts }] = await Promise.all([
        supabase.from('clients').select('client_name, email').eq('id', clientId).single(),
        supabase.from('client_contacts').select('id, full_name, email').eq('client_id', clientId),
      ])
      const same = (contacts || []).find(c => norm(c.full_name) === norm(name) && (!lead.email || !c.email || norm(c.email) === norm(lead.email)))
      if (same) contactId = same.id
      else if (!(client && isMainContactRow({ full_name: name, email: lead.email }, client) && !createdClient)) {
        const { data: ct, error: ctErr } = await supabase.from('client_contacts').insert({
          org_id: orgId, client_id: clientId, full_name: name, title: lead.title || null,
          email: lead.email || null, phone: lead.phone || null, is_primary: createdClient, notes: '', location_id: null,
        }).select('id').single()
        if (ctErr) { setError('The client was saved, but the contact could not be added. ' + ctErr.message); setSaving(false); return }
        contactId = ct?.id || null
      }
    }

    // Keep the lead's history on the client
    const bodyLines = [
      lead.source && `Source: ${lead.source}`,
      lead.est_value && `Estimated value: $${Number(lead.est_value).toLocaleString()}`,
      lead.notes && `\n${lead.notes}`,
    ].filter(Boolean)
    await supabase.from('activities').insert({
      org_id: orgId, user_id: userId, client_id: clientId, contact_id: contactId,
      type: 'note', title: `Converted from lead: ${name}`, body: bodyLines.join('\n') || null,
      source: 'system', occurred_at: new Date().toISOString(),
    })

    const { error: lErr } = await supabase.from('leads').update({
      status: 'converted', converted_at: new Date().toISOString(),
      converted_client_id: clientId, converted_contact_id: contactId,
    }).eq('id', lead.id)
    if (lErr) { setError('The client was saved, but the lead could not be marked converted. ' + lErr.message); setSaving(false); return }

    if (createdClient) {
      const { data: { session } } = await supabase.auth.getSession()
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }
      const body = JSON.stringify({ clientId })
      ;['zoho-push-client', 'qbo-push-client', 'stripe-push-client'].forEach(fn =>
        fetch(`${FN}/${fn}`, { method: 'POST', headers, body }).catch(() => {}))
    }

    setSaving(false)
    onConverted?.()
    if (makeProposal) {
      const q = new URLSearchParams({ clientId, leadId: lead.id, ...(contactId ? { contactId } : {}) })
      navigate(`/new?${q.toString()}`)
    } else {
      navigate(`/client/${clientId}`)
    }
  }

  const inputClass = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'
  const choice = (active) => `flex-1 px-3 py-2 rounded-lg border text-sm text-left transition-colors ${active ? 'border-[#C8622A] bg-[#C8622A]/10 text-fp-text' : 'border-fp-border text-fp-muted hover:text-fp-text'}`

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-fp-card border border-fp-border rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6" onClick={e => e.stopPropagation()}>
        <h2 className="text-fp-text text-lg font-bold">Convert lead</h2>
        <p className="text-fp-muted text-sm mt-1 mb-5">{lead.full_name}{lead.company ? ` · ${lead.company}` : ''}</p>

        <p className="text-fp-muted text-xs uppercase tracking-wide mb-2">Client</p>
        <div className="flex gap-2 mb-4">
          <button type="button" onClick={() => setMode('new')} className={choice(mode === 'new')}>Create new client</button>
          <button type="button" onClick={() => setMode('existing')} className={choice(mode === 'existing')}>Link existing client</button>
        </div>

        {mode === 'new' ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <button type="button" onClick={() => setClientType('commercial')} className={choice(clientType === 'commercial')}>Commercial</button>
              <button type="button" onClick={() => setClientType('residential')} className={choice(clientType === 'residential')}>Residential</button>
            </div>
            {clientType === 'commercial' ? (
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Company name</label>
                <input type="text" value={company} onChange={e => setCompany(e.target.value)} className={inputClass} placeholder="Company" />
                <p className="text-fp-muted text-xs mt-1">{lead.full_name} is added as the main contact.</p>
              </div>
            ) : (
              <p className="text-fp-muted text-xs">A residential client is created for {lead.full_name}.</p>
            )}
          </div>
        ) : (
          <div>
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} className={inputClass} placeholder="Search clients..." />
            <div className="mt-2 max-h-56 overflow-y-auto border border-fp-border rounded-lg divide-y divide-fp-border">
              {filtered.length === 0 && <p className="text-fp-muted text-sm p-3">No clients match.</p>}
              {filtered.map(c => (
                <button key={c.id} type="button" onClick={() => setExistingId(c.id)}
                  className={`w-full text-left px-3 py-2 text-sm transition-colors ${existingId === c.id ? 'bg-[#C8622A]/10 text-fp-text' : 'text-fp-muted hover:text-fp-text hover:bg-fp-inset'}`}>
                  <span className="text-fp-text">{clientLabel(c)}</span>
                  {c.client_type !== 'residential' && c.client_name && <span className="text-xs"> · {c.client_name}</span>}
                </button>
              ))}
            </div>
            <p className="text-fp-muted text-xs mt-1">{lead.full_name} is added to this client's contacts if they aren't there already.</p>
          </div>
        )}

        {canCreateProposal && (
          <label className="flex items-center gap-2 mt-5 text-sm text-fp-text cursor-pointer">
            <input type="checkbox" checked={makeProposal} onChange={e => setMakeProposal(e.target.checked)} className="accent-[#C8622A]" />
            Start a proposal next
          </label>
        )}

        {error && <p className="text-red-400 text-sm mt-3">{error}</p>}

        <div className="flex justify-end gap-2 mt-6">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-fp-muted hover:text-fp-text">Cancel</button>
          <button type="button" onClick={convert} disabled={saving}
            className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] disabled:opacity-50">
            {saving ? 'Converting...' : 'Convert'}
          </button>
        </div>
      </div>
    </div>
  )
}
