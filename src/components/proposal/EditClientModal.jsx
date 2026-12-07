import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import { isMainContactRow } from '../../lib/contacts'

const inputClass = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand disabled:opacity-60"

// Who this proposal is for. Changes here only affect the proposal: the client's main contact is
// never overwritten, and a new person is added to the client's contacts.
// editClientForm: { client_id, contact_id ('' = main contact | contact id | '__new__' | '__none__'),
//                   company, client_name, client_email, new_contact: { full_name, title, email, phone } }
export default function EditClientModal({ allClients, editClientForm, setEditClientForm, savingClient, onSave, onClose }) {
  const [clientContacts, setClientContacts] = useState([])
  const client = allClients.find(c => c.id === editClientForm.client_id) || null
  const nc = editClientForm.new_contact || { full_name: '', title: '', email: '', phone: '' }

  useEffect(() => {
    const cid = editClientForm.client_id
    if (!cid) return
    supabase.from('client_contacts').select('*').eq('client_id', cid)
      .order('is_primary', { ascending: false }).order('full_name', { ascending: true })
      .then(({ data }) => setClientContacts(data || []))
  }, [editClientForm.client_id])

  const pickClient = (cid) => {
    const found = allClients.find(c => c.id === cid)
    setClientContacts([])
    setEditClientForm(p => ({
      ...p, client_id: cid, contact_id: '',
      ...(found ? { company: found.company || '', client_name: found.client_name || '', client_email: found.email || '' } : {}),
    }))
  }

  const pickContact = (value) => {
    setEditClientForm(p => {
      if (value === '') return { ...p, contact_id: '', client_name: client?.client_name || '', client_email: client?.email || '' }
      if (value === '__none__') return { ...p, contact_id: '__none__', client_name: '', client_email: '' }
      if (value === '__new__') return { ...p, contact_id: '__new__', client_name: nc.full_name, client_email: nc.email }
      const c = clientContacts.find(x => x.id === value)
      return { ...p, contact_id: value, client_name: c?.full_name || '', client_email: c?.email || '' }
    })
  }

  const setNew = (field, value) => setEditClientForm(p => {
    const next = { ...(p.new_contact || {}), [field]: value }
    return { ...p, new_contact: next, ...(field === 'full_name' ? { client_name: value } : {}), ...(field === 'email' ? { client_email: value } : {}) }
  })

  const listed = clientContacts.filter(c => !isMainContactRow(c, client))

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
      <div className="bg-fp-card rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <h3 className="text-fp-text font-bold text-lg mb-1">Edit Client Info</h3>
        <p className="text-fp-muted text-sm mb-5">Changes here only affect this proposal. The client's main contact isn't changed.</p>
        <div className="space-y-3">
          <div>
            <label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-client">Client</label>
            <select id="ec-client" value={editClientForm.client_id || ''} onChange={e => pickClient(e.target.value)} className={inputClass}>
              <option value="">— No client linked —</option>
              {allClients.map(c => <option key={c.id} value={c.id}>{c.company}{c.client_name ? ` — ${c.client_name}` : ''}</option>)}
            </select>
          </div>

          {client ? (
            <>
              <div>
                <label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-contact">Contact</label>
                <select id="ec-contact" value={editClientForm.contact_id || ''} onChange={e => pickContact(e.target.value)} className={inputClass}>
                  <option value="">{client.client_name ? `${client.client_name}${client.email ? ` — ${client.email}` : ''} (main contact)` : '— Main client contact —'}</option>
                  {listed.map(c => (
                    <option key={c.id} value={c.id}>{c.full_name}{c.title ? ` · ${c.title}` : ''}{c.email ? ` — ${c.email}` : ''}</option>
                  ))}
                  <option value="__new__">+ New contact…</option>
                  <option value="__none__">— No specific contact —</option>
                </select>
              </div>
              {editClientForm.contact_id === '__new__' && (
                <div className="grid grid-cols-2 gap-3 bg-fp-inset rounded-lg p-3">
                  <div className="col-span-2"><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-nc-name">Name *</label><input id="ec-nc-name" type="text" value={nc.full_name} onChange={e => setNew('full_name', e.target.value)} className={inputClass} /></div>
                  <div><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-nc-title">Title</label><input id="ec-nc-title" type="text" value={nc.title} onChange={e => setNew('title', e.target.value)} className={inputClass} /></div>
                  <div><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-nc-phone">Phone</label><input id="ec-nc-phone" type="tel" value={nc.phone} onChange={e => setNew('phone', e.target.value)} className={inputClass} /></div>
                  <div className="col-span-2"><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-nc-email">Email</label><input id="ec-nc-email" type="email" value={nc.email} onChange={e => setNew('email', e.target.value)} className={inputClass} /></div>
                  <p className="col-span-2 text-fp-muted text-xs">Added to {client.company}'s contacts.</p>
                </div>
              )}
              {editClientForm.contact_id !== '__new__' && editClientForm.contact_id !== '__none__' && (editClientForm.client_name || editClientForm.client_email) && (
                <p className="text-fp-muted text-xs">This proposal goes to <span className="text-fp-text">{editClientForm.client_name || '—'}</span>{editClientForm.client_email ? <> · <span className="text-[#C8622A]">{editClientForm.client_email}</span></> : null}</p>
              )}
            </>
          ) : (
            <>
              <div><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-company">Company</label><input id="ec-company" type="text" value={editClientForm.company} onChange={e => setEditClientForm(p => ({ ...p, company: e.target.value }))} className={inputClass} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-name">Contact Name</label><input id="ec-name" type="text" value={editClientForm.client_name} onChange={e => setEditClientForm(p => ({ ...p, client_name: e.target.value }))} className={inputClass} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block" htmlFor="ec-email">Email</label><input id="ec-email" type="email" value={editClientForm.client_email} onChange={e => setEditClientForm(p => ({ ...p, client_email: e.target.value }))} className={inputClass} /></div>
            </>
          )}
        </div>
        <div className="flex gap-3 mt-5">
          <button onClick={onClose} className="flex-1 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">Cancel</button>
          <button onClick={onSave} disabled={savingClient} className="flex-1 bg-fp-brand text-white py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">{savingClient ? 'Saving...' : 'Save Changes'}</button>
        </div>
      </div>
    </div>
  )
}
