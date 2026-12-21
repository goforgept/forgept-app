// Designer-only: start a project under a client (existing or new), with an optional contact and location.
// A project is a proposal row underneath, so when the company upgrades to the full suite every project
// is already a proposal tied to the right client, contact and site.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabase'
import { clientName } from '../../utils/client'

const inputCls = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]'
const labelCls = 'text-fp-muted text-xs mb-1 block'

export default function NewProjectModal({ profile, presetClientId = null, onCreated, onClose }) {
  const [clients, setClients] = useState([])
  const [clientSearch, setClientSearch] = useState('')
  const [clientId, setClientId] = useState(presetClientId || '')
  const [newClientMode, setNewClientMode] = useState(false)
  const [newClient, setNewClient] = useState({ company: '', contact: '', email: '', phone: '' })

  const [contacts, setContacts] = useState([])
  const [contactId, setContactId] = useState('')          // '' = none, '__new__' = add a person
  const [newContact, setNewContact] = useState({ full_name: '', email: '', phone: '' })
  const [locations, setLocations] = useState([])
  const [locationId, setLocationId] = useState('')

  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!profile?.org_id) return
    supabase.from('clients').select('*')
      .eq('org_id', profile.org_id).is('archived_at', null).order('company', { ascending: true })
      .then(({ data }) => setClients(data || []))
  }, [profile?.org_id])

  // Contacts and locations for the chosen client
  useEffect(() => {
    setContacts([]); setLocations([]); setContactId(''); setLocationId('')
    if (!clientId || newClientMode) return
    let cancelled = false
    Promise.all([
      supabase.from('client_contacts').select('id, full_name, email, phone, is_primary').eq('client_id', clientId)
        .order('is_primary', { ascending: false }).order('full_name', { ascending: true }),
      supabase.from('client_locations').select('id, site_name, address, city, state').eq('client_id', clientId)
        .order('site_name', { ascending: true }),
    ]).then(([{ data: c }, { data: l }]) => {
      if (cancelled) return
      setContacts(c || []); setLocations(l || [])
      const primary = (c || []).find(x => x.is_primary)
      if (primary) setContactId(primary.id)
    })
    return () => { cancelled = true }
  }, [clientId, newClientMode])

  const shownClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase()
    return q ? clients.filter(c => (clientName(c) || '').toLowerCase().includes(q) || (c.company || '').toLowerCase().includes(q)) : clients
  }, [clients, clientSearch])
  const selectedClient = clients.find(c => c.id === clientId) || null

  const valid = name.trim() && (newClientMode ? newClient.company.trim() : clientId)
    && !(contactId === '__new__' && !newContact.full_name.trim())

  const create = async () => {
    if (!valid || saving) return
    setSaving(true); setError('')
    try {
      let cid = clientId
      let company = selectedClient ? (selectedClient.company || clientName(selectedClient)) : ''
      let contact = null

      if (newClientMode) {
        const { data: c, error: cErr } = await supabase.from('clients').insert({
          org_id: profile.org_id, company: newClient.company.trim(), client_name: newClient.contact.trim(),
          email: newClient.email.trim(), phone: newClient.phone.trim() || null, active: true,
        }).select('id, company').single()
        if (cErr) throw new Error('Could not add the client: ' + cErr.message)
        cid = c.id; company = c.company
        if (newClient.contact.trim()) {
          const { data: pc } = await supabase.from('client_contacts').insert({
            org_id: profile.org_id, client_id: c.id, full_name: newClient.contact.trim(),
            email: newClient.email.trim() || null, phone: newClient.phone.trim() || null, is_primary: true, notes: '', location_id: null,
          }).select('id, full_name, email').single()
          contact = pc || null
        }
      } else if (contactId === '__new__') {
        const { data: nc, error: ncErr } = await supabase.from('client_contacts').insert({
          org_id: profile.org_id, client_id: cid, full_name: newContact.full_name.trim(),
          email: newContact.email.trim() || null, phone: newContact.phone.trim() || null, is_primary: contacts.length === 0, notes: '', location_id: null,
        }).select('id, full_name, email').single()
        if (ncErr) throw new Error('Could not add the contact: ' + ncErr.message)
        contact = nc
      } else if (contactId) {
        contact = contacts.find(x => x.id === contactId) || null
      }

      const { data: proposal, error: pErr } = await supabase.from('proposals').insert({
        org_id: profile.org_id, user_id: profile.id,
        proposal_name: name.trim(), job_description: name.trim(), status: 'Draft',
        client_id: cid, company,
        contact_id: contact?.id || null,
        client_name: contact?.full_name || selectedClient?.client_name || newClient.contact.trim() || '',
        client_email: contact?.email || selectedClient?.email || newClient.email.trim() || '',
        location_id: locationId || null,
        rep_name: profile.full_name || null, rep_email: profile.email || null,
      }).select('id').single()
      if (pErr) throw new Error('Could not create the project: ' + pErr.message)
      onCreated(proposal.id)
    } catch (e) {
      setError(e.message || String(e))
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-12 px-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-fp-card border border-fp-border rounded-2xl w-full max-w-lg mb-12 p-6 space-y-4" onClick={e => e.stopPropagation()}>
        <div>
          <h3 className="text-fp-text font-bold text-base">New Project</h3>
          <p className="text-fp-muted text-xs mt-0.5">Projects are saved under the client, so everything stays organized.</p>
        </div>

        <div>
          <label htmlFor="np-name" className={labelCls}>Project name <span className="text-[#C8622A]">*</span></label>
          <input id="np-name" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Main Office Camera Upgrade" className={inputCls} />
        </div>

        {/* Client */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={labelCls + ' mb-0'}>Client <span className="text-[#C8622A]">*</span></span>
            {!presetClientId && (
              <button type="button" onClick={() => { setNewClientMode(m => !m); setClientId('') }} className="text-[#C8622A] text-xs hover:underline">
                {newClientMode ? 'Pick an existing client' : '+ New client'}
              </button>
            )}
          </div>
          {newClientMode ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input id="np-company" aria-label="Company" value={newClient.company} onChange={e => setNewClient(p => ({ ...p, company: e.target.value }))} placeholder="Company *" className={inputCls + ' sm:col-span-2'} />
              <input id="np-contact" aria-label="Contact name" value={newClient.contact} onChange={e => setNewClient(p => ({ ...p, contact: e.target.value }))} placeholder="Contact name" className={inputCls} />
              <input id="np-phone" aria-label="Phone" value={newClient.phone} onChange={e => setNewClient(p => ({ ...p, phone: e.target.value }))} placeholder="Phone" className={inputCls} />
              <input id="np-email" aria-label="Email" type="email" value={newClient.email} onChange={e => setNewClient(p => ({ ...p, email: e.target.value }))} placeholder="Email" className={inputCls + ' sm:col-span-2'} />
            </div>
          ) : presetClientId ? (
            <p className="text-fp-text text-sm font-medium">{selectedClient ? clientName(selectedClient) : 'Loading…'}</p>
          ) : (
            <>
              {clients.length > 8 && (
                <input id="np-client-search" aria-label="Search clients" value={clientSearch} onChange={e => setClientSearch(e.target.value)} placeholder="Search clients…" className={inputCls} />
              )}
              <select id="np-client" aria-label="Client" value={clientId} onChange={e => setClientId(e.target.value)} className={inputCls}>
                <option value="">{clients.length ? '— Choose a client —' : 'No clients yet — add one'}</option>
                {shownClients.map(c => <option key={c.id} value={c.id}>{clientName(c)}</option>)}
              </select>
            </>
          )}
        </div>

        {/* Contact + location for an existing client */}
        {!newClientMode && clientId && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="np-contact-pick" className={labelCls}>Contact</label>
              <select id="np-contact-pick" value={contactId} onChange={e => setContactId(e.target.value)} className={inputCls}>
                <option value="">— None —</option>
                {contacts.map(c => <option key={c.id} value={c.id}>{c.full_name}{c.is_primary ? ' (primary)' : ''}</option>)}
                <option value="__new__">+ Add a person</option>
              </select>
            </div>
            <div>
              <label htmlFor="np-location" className={labelCls}>Location</label>
              <select id="np-location" value={locationId} onChange={e => setLocationId(e.target.value)} className={inputCls}>
                <option value="">— Main address —</option>
                {locations.map(l => <option key={l.id} value={l.id}>{l.site_name || [l.address, l.city].filter(Boolean).join(', ')}</option>)}
              </select>
            </div>
            {contactId === '__new__' && (
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input id="np-nc-name" aria-label="Contact name" value={newContact.full_name} onChange={e => setNewContact(p => ({ ...p, full_name: e.target.value }))} placeholder="Name *" className={inputCls} />
                <input id="np-nc-email" aria-label="Contact email" type="email" value={newContact.email} onChange={e => setNewContact(p => ({ ...p, email: e.target.value }))} placeholder="Email" className={inputCls} />
                <input id="np-nc-phone" aria-label="Contact phone" value={newContact.phone} onChange={e => setNewContact(p => ({ ...p, phone: e.target.value }))} placeholder="Phone" className={inputCls} />
              </div>
            )}
          </div>
        )}

        {error && <p className="text-red-400 text-xs">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button onClick={onClose} className="flex-1 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">Cancel</button>
          <button onClick={create} disabled={!valid || saving}
            className="flex-1 bg-fp-brand text-white py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
            {saving ? 'Creating…' : 'Create & Open Designer'}
          </button>
        </div>
      </div>
    </div>
  )
}
