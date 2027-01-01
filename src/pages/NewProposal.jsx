import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'
import { fetchTiers } from '../lib/pricingTiers'
import { isMainContactRow } from '../lib/contacts'

const INDUSTRIES = [
  'Electrical', 'Mechanical', 'Plumbing', 'HVAC', 'Audio/Visual', 'Security',
  'Low Voltage', 'General Contractor', 'Roofing', 'Home Improvement', 'Flooring',
  'Painting', 'Landscaping', 'Solar', 'Fire Protection', 'Telecom', 'IT / Networking', 'Other'
]

export default function NewProposal() {
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useProfile()
  const [saving, setSaving] = useState(false)
  const [clients, setClients] = useState([])
  const [selectedClientId, setSelectedClientId] = useState('')
  const [locations, setLocations] = useState([])
  const [selectedLocationId, setSelectedLocationId] = useState('')
  const [clientContacts, setClientContacts] = useState([])
  const [selectedContactId, setSelectedContactId] = useState('__main__')
  // "+ New contact" on an existing client: saved to the client's contacts, never over the main contact
  const [newContact, setNewContact] = useState({ full_name: '', title: '', email: '', phone: '' })
  const setNewContactField = (field, value) => {
    setNewContact(prev => ({ ...prev, [field]: value }))
    if (field === 'full_name') setForm(prev => ({ ...prev, client_name: value }))
    if (field === 'email') setForm(prev => ({ ...prev, client_email: value }))
  }
  const [taxRate, setTaxRate] = useState('')
  const [taxExempt, setTaxExempt] = useState(false)
  const [errors, setErrors] = useState({})
  // Manufacturer partner tiers: set the tier when this proposal creates a new client
  const [tiers, setTiers] = useState([])
  const [newTierId, setNewTierId] = useState('')
  useEffect(() => {
    if (profile?.org_id && profile?.organizations?.org_type === 'manufacturer') fetchTiers(profile.org_id).then(setTiers)
  }, [profile?.org_id, profile?.organizations?.org_type])

  const [dealAmount, setDealAmount] = useState('')
  const [form, setForm] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 45)
    return {
      job_description: '',
      client_name: '',
      company: '',
      client_email: '',
      close_date: d.toISOString().split('T')[0],
      industry: '',
      rep_name: '',
      rep_email: '',
      rep_phone: '',
      rep_title: '',
    }
  })

  useEffect(() => { if (profile?.org_id) fetchData() }, [profile?.org_id])

  const fetchData = async () => {
    if (profile) {
      setForm(prev => ({
        ...prev,
        rep_name: profile.full_name || '',
        rep_email: profile.email || '',
        rep_phone: profile.phone || '',
        rep_title: profile.job_title || '',
      }))
      setTaxRate(profile.organizations?.default_tax_rate ?? '')

      if (profile.org_id) {
        const { data: clientsData } = await supabase
          .from('clients')
          .select('id, company, client_name, email, industry')
          .eq('org_id', profile.org_id)
          .order('company', { ascending: true })
        setClients(clientsData || [])
      }
    }

    // Handle pre-selected client from URL
    const params = new URLSearchParams(location.search)
    const clientId = params.get('clientId')
    if (clientId) {
      setSelectedClientId(clientId)
      await prefillClient(clientId, params.get('locationId'), params.get('contactId'))
    }
  }

  const prefillClient = async (clientId, preselectedLocationId = null, preselectedContactId = null) => {
    const [{ data }, { data: locs }, { data: contacts }] = await Promise.all([
      supabase.from('clients').select('*').eq('id', clientId).single(),
      supabase.from('client_locations').select('*').eq('client_id', clientId).order('site_name', { ascending: true }),
      supabase.from('client_contacts').select('*').eq('client_id', clientId).order('is_primary', { ascending: false }).order('full_name', { ascending: true }),
    ])
    if (data) {
      setForm(prev => ({
        ...prev,
        client_name: data.client_name || '',
        company: data.company || '',
        client_email: data.email || '',
        industry: data.industry || prev.industry,
      }))
      setClientContacts(contacts || [])
      setSelectedContactId(preselectedContactId && (contacts || []).some(c => c.id === preselectedContactId) ? preselectedContactId : '__main__')
    }
    setLocations(locs || [])
    if (preselectedLocationId && locs?.some(l => l.id === preselectedLocationId)) {
      setSelectedLocationId(preselectedLocationId)
    }
  }

  const handleClientSelect = async (clientId) => {
    setSelectedClientId(clientId)
    setSelectedLocationId('')
    setSelectedContactId('__main__')
    setLocations([])
    setClientContacts([])
    if (clientId) {
      await prefillClient(clientId)
    } else {
      setForm(prev => ({ ...prev, client_name: '', company: '', client_email: '' }))
    }
  }

  const handleContactSelect = (value) => {
    setSelectedContactId(value)
    if (value === '__main__') {
      const client = clients.find(c => c.id === selectedClientId)
      setForm(prev => ({ ...prev, client_name: client?.client_name || '', client_email: client?.email || '' }))
    } else if (value === '__none__') {
      setForm(prev => ({ ...prev, client_name: '', client_email: '' }))
    } else if (value === '__new__') {
      setForm(prev => ({ ...prev, client_name: newContact.full_name, client_email: newContact.email }))
    } else {
      const contact = clientContacts.find(c => c.id === value)
      if (contact) setForm(prev => ({ ...prev, client_name: contact.full_name || '', client_email: contact.email || '' }))
    }
  }

  const validate = () => {
    const e = {}
    if (!form.job_description.trim()) e.job_description = 'Deal name is required'
    if (!form.company.trim() && !selectedClientId) e.company = 'Company is required'
    if (selectedClientId && selectedContactId === '__new__' && !newContact.full_name.trim()) e.new_contact = 'Enter the new contact\'s name'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async () => {
    if (!validate()) return
    setSaving(true)

    // Auto-generate quote number
    let quoteNumber = ''
    if (profile?.org_id) {
      const { data: org } = await supabase.from('organizations').select('quote_counter').eq('id', profile.org_id).single()
      quoteNumber = `Q-${org.quote_counter}`
      await supabase.from('organizations').update({ quote_counter: org.quote_counter + 1 }).eq('id', profile.org_id)
    }

    // Create client if new
    const params = new URLSearchParams(location.search)
    let clientId = params.get('clientId') || selectedClientId || null
    let resolvedContactId = selectedContactId && !['__main__', '__none__', '__new__'].includes(selectedContactId) ? selectedContactId : null
    // New person on an existing client: add them to the client's contacts (the main contact is left alone)
    if (clientId && selectedContactId === '__new__') {
      const { data: nc, error: ncErr } = await supabase.from('client_contacts').insert({
        org_id: profile?.org_id, client_id: clientId,
        full_name: newContact.full_name.trim(), title: newContact.title.trim() || null,
        email: newContact.email.trim() || null, phone: newContact.phone.trim() || null,
        is_primary: false, notes: '', location_id: null,
      }).select('id').single()
      if (ncErr) { alert('Could not add the contact: ' + ncErr.message); setSaving(false); return }
      resolvedContactId = nc.id
    }
    if (!clientId && form.company.trim()) {
      const { data: newClient } = await supabase.from('clients').insert({
        org_id: profile?.org_id,
        company: form.company,
        client_name: form.client_name || '',
        email: form.client_email || '',
        industry: form.industry || '',
        active: true,
        ...(tiers.length ? { pricing_tier_id: newTierId || null } : {}),
      }).select().single()
      if (newClient) {
        clientId = newClient.id
        // The first person on a new client is their primary contact: keep them in the contacts list too
        if ((form.client_name || '').trim()) {
          const { data: pc } = await supabase.from('client_contacts').insert({
            org_id: profile?.org_id, client_id: newClient.id,
            full_name: form.client_name.trim(), email: (form.client_email || '').trim() || null,
            is_primary: true, notes: '', location_id: null,
          }).select('id').single()
          if (pc) resolvedContactId = pc.id
        }
        // Push new client to Zoho and QBO if connected (fire-and-forget)
        const { data: { session } } = await supabase.auth.getSession()
        const pushHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }
        const pushBody = JSON.stringify({ clientId: newClient.id })
        fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/zoho-push-client', { method: 'POST', headers: pushHeaders, body: pushBody }).catch(() => {})
        fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/qbo-push-client', { method: 'POST', headers: pushHeaders, body: pushBody }).catch(() => {})
      }
    }

    const taxRateVal = taxExempt ? 0 : (parseFloat(taxRate) || 0)
    // Cover page default lives on the org; read it here (not in PROFILE_SELECT) so a missing column can't break login
    const { data: coverDefault, error: coverErr } = await supabase.from('organizations').select('default_show_cover_page').eq('id', profile?.org_id).single()
    // Column missing → leave show_cover_page to the DB default; otherwise follow the setting either way
    const coverPageField = coverErr ? {} : { show_cover_page: !!coverDefault?.default_show_cover_page }

    const { data: proposal, error } = await supabase.from('proposals').insert({
      proposal_name: form.job_description,
      user_id: profile?.id,
      org_id: profile?.org_id,
      client_id: clientId || null,
      contact_id: resolvedContactId,
      location_id: selectedLocationId || null,
      rep_name: form.rep_name,
      rep_email: form.rep_email,
      rep_phone: form.rep_phone || null,
      rep_title: form.rep_title || null,
      client_name: form.client_name,
      company: form.company,
      client_email: form.client_email,
      close_date: form.close_date,
      quote_expires_at: (() => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().split('T')[0] })(),
      industry: form.industry,
      job_description: form.job_description,
      status: 'Draft',
      quote_number: quoteNumber,
      tax_rate: taxRateVal,
      tax_exempt: taxExempt,
      hide_material_prices: profile?.organizations?.default_hide_material_prices || false,
      lump_sum_pricing: profile?.organizations?.default_hide_material_prices || false,
      hide_labor_breakdown: profile?.organizations?.default_hide_labor_breakdown || false,
      lump_sum_labor: profile?.organizations?.default_lump_sum_labor || false,
      tc_font_size: profile?.organizations?.default_tc_font_size || 9,
      show_msrp: profile?.organizations?.feature_msrp || false,
      show_warranty: true,
      ...coverPageField,
      labor_items: [],
      proposal_value: parseFloat(dealAmount) || 0,
      total_customer_value: parseFloat(dealAmount) || 0,
      total_your_cost: 0,
      total_gross_margin_dollars: 0,
      total_gross_margin_percent: 0,
    }).select().single()

    if (error) { alert('Error creating deal: ' + error.message); setSaving(false); return }

    // Started from Convert lead: link the lead to this proposal (only if it was converted to this client)
    const leadId = new URLSearchParams(location.search).get('leadId')
    if (leadId && clientId) {
      await supabase.from('leads').update({ converted_proposal_id: proposal.id })
        .eq('id', leadId).eq('converted_client_id', clientId).is('converted_proposal_id', null)
    }

    // Push new deal to Zoho CRM (fire-and-forget)
    const { data: { session: sess } } = await supabase.auth.getSession()
    if (sess?.access_token) {
      fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/zoho-push-client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.access_token}` },
        body: JSON.stringify({ proposalId: proposal.id }),
      }).catch(() => {})
    }

    navigate(`/proposal/${proposal.id}`)
  }

  const inputClass = (field) =>
    `w-full bg-fp-inset text-fp-text border rounded-xl px-4 py-3 text-sm focus:outline-none transition-colors placeholder-[#3a4d65] ${
      errors[field] ? 'border-red-500/60 focus:border-red-400' : 'border-fp-border focus:border-fp-brand'
    }`

  const selectedClient = clients.find(c => c.id === selectedClientId)

  return (
    <div className="min-h-screen bg-fp-bg">

      {/* Top bar */}
      <div className="border-b border-[#1a2d45] px-6 py-4 flex justify-between items-center bg-fp-inset">
        <div className="flex items-center gap-3">
          <span className="text-fp-text font-bold text-lg">ForgePt<span className="text-[#C8622A]">.</span></span>
          <span className="text-fp-muted text-sm">›</span>
          <span className="text-fp-muted text-sm">Create Deal</span>
        </div>
        <button onClick={() => navigate(-1)} className="text-fp-muted hover:text-fp-text text-sm transition-colors">
          Cancel
        </button>
      </div>

      <div className="max-w-2xl mx-auto px-6 py-12">

        {/* Header */}
        <div className="mb-10">
          <h1 className="text-fp-text text-3xl font-bold tracking-tight mb-2">Create Deal</h1>
          <p className="text-fp-muted text-sm">Fill in the basics. You'll add your BOM, labor, and scope once the deal is created.</p>
        </div>

        <div className="space-y-6">

          {/* Deal Name */}
          <div className="bg-fp-inset border border-[#1a2d45] rounded-2xl p-6">
            <label className="text-fp-text text-sm font-semibold block mb-1">
              Deal Name <span className="text-[#C8622A]">*</span>
            </label>
            <p className="text-fp-muted text-xs mb-3">What is this job? e.g. "Access Control Upgrade — Main Office"</p>
            <input
              type="text"
              value={form.job_description}
              onChange={e => { setForm(prev => ({ ...prev, job_description: e.target.value })); setErrors(prev => ({ ...prev, job_description: '' })) }}
              placeholder="e.g. 8 Camera Security Install — Warehouse"
              className={inputClass('job_description')}
              autoFocus
            />
            {errors.job_description && <p className="text-red-400 text-xs mt-1">{errors.job_description}</p>}
          </div>

          {/* Client */}
          <div className="bg-fp-inset border border-[#1a2d45] rounded-2xl p-6 space-y-4">
            <div>
              <label className="text-fp-text text-sm font-semibold block mb-3">Client</label>
              <select
                value={selectedClientId}
                onChange={e => handleClientSelect(e.target.value)}
                className="w-full bg-fp-bg text-fp-text border border-fp-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-fp-brand transition-colors"
              >
                <option value="">— Select existing client or add new below —</option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.company}{c.client_name ? ` — ${c.client_name}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Location picker — only shows if client has locations */}
            {locations.length > 0 && (
              <div>
                <label className="text-fp-muted text-xs font-semibold block mb-1 uppercase tracking-wide">Job Site Location</label>
                <select
                  value={selectedLocationId}
                  onChange={e => setSelectedLocationId(e.target.value)}
                  className="w-full bg-fp-bg text-fp-text border border-fp-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-fp-brand transition-colors"
                >
                  <option value="">— Main address (no specific location) —</option>
                  {locations.map(l => {
                    const addr = [l.address, l.city, l.state].filter(Boolean).join(', ')
                    return (
                      <option key={l.id} value={l.id}>
                        {l.site_name}{addr ? ` — ${addr}` : ''}
                      </option>
                    )
                  })}
                </select>
              </div>
            )}

            {/* Contact picker — only shows when a client is selected */}
            {selectedClientId && (
              <div>
                <label className="text-fp-muted text-xs font-semibold block mb-1 uppercase tracking-wide">Deal Contact</label>
                <select
                  value={selectedContactId}
                  onChange={e => handleContactSelect(e.target.value)}
                  className="w-full bg-fp-bg text-fp-text border border-fp-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-fp-brand transition-colors"
                >
                  {(() => {
                    const client = clients.find(c => c.id === selectedClientId)
                    const mainLabel = client?.client_name
                      ? `${client.client_name}${client.email ? ` — ${client.email}` : ''} (main contact)`
                      : '— Main client contact —'
                    return <option value="__main__">{mainLabel}</option>
                  })()}
                  {clientContacts.filter(c => !isMainContactRow(c, clients.find(cl => cl.id === selectedClientId))).map(c => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}{c.title ? ` · ${c.title}` : ''}{c.email ? ` — ${c.email}` : ''}
                    </option>
                  ))}
                  <option value="__new__">+ New contact…</option>
                  <option value="__none__">— No specific contact —</option>
                </select>
                {selectedContactId === '__new__' && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="text-fp-muted text-xs mb-1 block" htmlFor="nc-name">Name <span className="text-[#C8622A]">*</span></label>
                      <input id="nc-name" type="text" value={newContact.full_name} onChange={e => { setNewContactField('full_name', e.target.value); setErrors(prev => ({ ...prev, new_contact: '' })) }} className={inputClass('new_contact')} />
                      {errors.new_contact && <p className="text-red-400 text-xs mt-1">{errors.new_contact}</p>}
                    </div>
                    <div>
                      <label className="text-fp-muted text-xs mb-1 block" htmlFor="nc-title">Title</label>
                      <input id="nc-title" type="text" value={newContact.title} onChange={e => setNewContactField('title', e.target.value)} className={inputClass('nc_title')} />
                    </div>
                    <div>
                      <label className="text-fp-muted text-xs mb-1 block" htmlFor="nc-email">Email</label>
                      <input id="nc-email" type="email" value={newContact.email} onChange={e => setNewContactField('email', e.target.value)} className={inputClass('nc_email')} />
                    </div>
                    <div>
                      <label className="text-fp-muted text-xs mb-1 block" htmlFor="nc-phone">Phone</label>
                      <input id="nc-phone" type="tel" value={newContact.phone} onChange={e => setNewContactField('phone', e.target.value)} className={inputClass('nc_phone')} />
                    </div>
                    <p className="col-span-2 text-fp-muted text-xs">Added to this client's contacts. Their main contact stays the same.</p>
                  </div>
                )}
                {selectedContactId && selectedContactId !== '__main__' && selectedContactId !== '__none__' && (() => {
                  const contact = clientContacts.find(c => c.id === selectedContactId)
                  return contact ? (
                    <p className="text-fp-muted text-xs mt-1.5">
                      Contact name and email on this deal will be set to <span className="text-fp-text">{contact.full_name}</span>{contact.email ? <> · <span className="text-[#C8622A]">{contact.email}</span></> : null}
                    </p>
                  ) : null
                })()}
              </div>
            )}

            {/* Manual client fields */}
            <div className={`grid grid-cols-2 gap-3 ${selectedClientId ? 'opacity-60' : ''}`}>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">
                  Company {!selectedClientId && <span className="text-[#C8622A]">*</span>}
                </label>
                <input
                  type="text"
                  value={form.company}
                  onChange={e => { setForm(prev => ({ ...prev, company: e.target.value })); setErrors(prev => ({ ...prev, company: '' })) }}
                  placeholder="Company name"
                  disabled={!!selectedClientId}
                  className={inputClass('company')}
                />
                {errors.company && <p className="text-red-400 text-xs mt-1">{errors.company}</p>}
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Contact Name</label>
                <input
                  type="text"
                  value={form.client_name}
                  onChange={e => setForm(prev => ({ ...prev, client_name: e.target.value }))}
                  placeholder="Contact name"
                  disabled={!!selectedClientId}
                  className={inputClass('client_name')}
                />
              </div>
              <div className="col-span-2">
                <label className="text-fp-muted text-xs mb-1 block">Client Email</label>
                <input
                  type="email"
                  value={form.client_email}
                  onChange={e => setForm(prev => ({ ...prev, client_email: e.target.value }))}
                  placeholder="client@company.com"
                  disabled={!!selectedClientId}
                  className={inputClass('client_email')}
                />
              </div>
              {tiers.length > 0 && !selectedClientId && (
                <div className="col-span-2">
                  <label className="text-fp-muted text-xs mb-1 block" htmlFor="np-tier">Partner Tier <span className="opacity-70">(for the new client)</span></label>
                  <select id="np-tier" value={newTierId} onChange={e => setNewTierId(e.target.value)} className={inputClass('pricing_tier')}>
                    <option value="">None (MSRP)</option>
                    {tiers.map(t => <option key={t.id} value={t.id}>{t.name} ({t.default_discount_percent}% off)</option>)}
                  </select>
                </div>
              )}
            </div>

            {selectedClientId && (
              <button
                onClick={() => handleClientSelect('')}
                className="text-fp-muted hover:text-[#C8622A] text-xs transition-colors"
              >
                ✕ Clear client — enter manually instead
              </button>
            )}
          </div>

          {/* Deal Details */}
          <div className="bg-fp-inset border border-[#1a2d45] rounded-2xl p-6">
            <label className="text-fp-text text-sm font-semibold block mb-4">Deal Details</label>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Industry</label>
                <select
                  value={form.industry}
                  onChange={e => setForm(prev => ({ ...prev, industry: e.target.value }))}
                  className="w-full bg-fp-bg text-fp-text border border-fp-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-fp-brand transition-colors"
                >
                  <option value="">Select industry</option>
                  {INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}
                </select>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Close Date</label>
                <input
                  type="date"
                  value={form.close_date}
                  onChange={e => setForm(prev => ({ ...prev, close_date: e.target.value }))}
                  className={inputClass('close_date')}
                />
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Deal Amount <span className="text-fp-muted/60 font-normal normal-case">(optional)</span></label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-fp-muted text-sm">$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={dealAmount}
                    onChange={e => setDealAmount(e.target.value)}
                    placeholder="0.00"
                    className={`${inputClass('dealAmount')} pl-7`}
                  />
                </div>
                <p className="text-fp-muted/60 text-[11px] mt-1">Auto-updates when you build a BOM</p>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Tax Rate %</label>
                <input
                  type="number"
                  value={taxRate}
                  onChange={e => setTaxRate(e.target.value)}
                  placeholder="e.g. 9.25"
                  disabled={taxExempt}
                  className={`${inputClass('taxRate')} ${taxExempt ? 'opacity-40' : ''}`}
                />
              </div>
              <div className="flex items-end pb-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <div
                    onClick={() => setTaxExempt(p => !p)}
                    className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${taxExempt ? 'bg-[#C8622A]' : 'bg-fp-inset'}`}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${taxExempt ? 'left-5' : 'left-0.5'}`} />
                  </div>
                  <span className="text-fp-muted text-sm">Tax Exempt</span>
                </label>
              </div>
            </div>
          </div>

          {/* Rep */}
          <div className="bg-fp-inset border border-[#1a2d45] rounded-2xl p-6">
            <label className="text-fp-text text-sm font-semibold block mb-4">Rep Details</label>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Rep Name</label>
                <input
                  type="text"
                  value={form.rep_name}
                  onChange={e => setForm(prev => ({ ...prev, rep_name: e.target.value }))}
                  className={inputClass('rep_name')}
                />
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Rep Email</label>
                <input
                  type="email"
                  value={form.rep_email}
                  onChange={e => setForm(prev => ({ ...prev, rep_email: e.target.value }))}
                  className={inputClass('rep_email')}
                />
              </div>
            </div>
          </div>

          {/* What happens next hint */}
          <div className="bg-[#C8622A]/8 border border-[#C8622A]/20 rounded-2xl px-5 py-4">
            <p className="text-[#C8622A] text-xs font-semibold uppercase tracking-wide mb-2">After creating your deal you can:</p>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                '📦 Add BOM line items',
                '⏱ Add labor',
                '✨ Generate SOW with AI',
                '📋 Load from a template',
                '📎 Upload Excel BOM',
                '🔍 Search product library',
              ].map(item => (
                <p key={item} className="text-fp-muted text-xs">{item}</p>
              ))}
            </div>
          </div>

          {/* Submit */}
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => navigate(-1)}
              className="px-6 py-3.5 text-fp-muted hover:text-fp-text text-sm transition-colors rounded-xl border border-[#1a2d45] hover:border-fp-border"
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={saving}
              className="flex-1 py-3.5 bg-fp-brand text-white rounded-xl font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50 text-sm flex items-center justify-center gap-2"
            >
              {saving ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Creating...
                </>
              ) : (
                'Create Deal →'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}