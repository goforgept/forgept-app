import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import GlobalProductsImport from '../components/GlobalProductsImport'
import AccessoriesEditor from '../components/AccessoriesEditor'

const PLANS = [
  { name: 'Trial', rate: 0, annual: false, color: 'text-yellow-400', bg: 'bg-yellow-500/20' },
  { name: 'Early Adopter Annual', rate: 1200, annual: true, color: 'text-green-400', bg: 'bg-green-500/20' },
  { name: 'Early Adopter', rate: 100, annual: false, color: 'text-green-400', bg: 'bg-green-500/20' },
  { name: 'Early Adopter - CRM/Designer Solo', rate: 800, annual: false, color: 'text-green-400', bg: 'bg-green-500/20' },
  { name: 'Early Adopter - CRM/Designer Solo Annual', rate: 800, annual: true, color: 'text-green-400', bg: 'bg-green-500/20' },
  { name: 'Designer Only', rate: 49, annual: false, color: 'text-blue-400', bg: 'bg-blue-500/20' },
  { name: 'Small Team', rate: 99, annual: false, color: 'text-purple-400', bg: 'bg-purple-500/20' },
  { name: 'Team', rate: 149, annual: false, color: 'text-indigo-400', bg: 'bg-indigo-500/20' },
  { name: 'Business', rate: 199, annual: false, color: 'text-[#C8622A]', bg: 'bg-[#C8622A]/20' },
  { name: 'QuickBooks Add-on', rate: 25, annual: false, color: 'text-yellow-400', bg: 'bg-yellow-500/20' },
  { name: 'Enterprise', rate: null, annual: false, color: 'text-green-400', bg: 'bg-green-500/20' },
]

function planMonthlyRate(planName) {
  const p = PLANS.find(p => p.name === planName)
  if (!p || p.rate == null) return null
  return p.annual ? p.rate / 12 : p.rate
}

function planARR(planName, monthlyRate) {
  const p = PLANS.find(p => p.name === planName)
  if (p?.annual) return p.rate  // use exact annual price, never re-derive from rounded monthly
  return (parseFloat(monthlyRate) || 0) * 12
}

const ORG_TYPES = [
  { value: 'integrator', label: 'Integrator', desc: 'Trades contractor — full BOM, proposals, POs' },
  { value: 'manufacturer', label: 'Manufacturer', desc: 'Product catalog, quotes, AI email tools' },
  { value: 'distributor', label: 'Distributor', desc: 'Dealer management, price lists, quotes' },
]

const emptyBillingForm = { plan: 'Trial', billing_status: 'trial', monthly_rate: 0, trial_ends_at: '', preferred_payment_method: 'ACH' }

const INDUSTRY_OPTIONS = [
  { key: 'security',    label: 'Security' },
  { key: 'fire_alarm',  label: 'Fire Alarm' },
  { key: 'av',          label: 'AV' },
  { key: 'hvac',        label: 'HVAC' },
  { key: 'electrical',  label: 'Electrical' },
  { key: 'das',         label: 'DAS' },
  { key: 'low_voltage', label: 'Low Voltage' },
  { key: 'it',          label: 'IT / Networking' },
]

function DesignerIndustryPicker({ selected, onChange }) {
  const toggle = (key) => {
    if (selected.includes(key)) onChange(selected.filter(k => k !== key))
    else onChange([...selected, key])
  }
  return (
    <div className="border border-[#2a3d55] rounded-lg divide-y divide-[#2a3d55] overflow-hidden">
      {INDUSTRY_OPTIONS.map(ind => (
        <label key={ind.key} className="flex items-center gap-3 px-3 py-2 bg-[#0F1C2E] cursor-pointer hover:bg-[#1a2d45] transition-colors">
          <input type="checkbox" checked={selected.includes(ind.key)} onChange={() => toggle(ind.key)}
            className="w-4 h-4 rounded accent-[#C8622A]" />
          <span className="text-white text-sm">{ind.label}</span>
        </label>
      ))}
    </div>
  )
}

function DesignerMfrPicker({ selected, onChange }) {
  const [manufacturers, setManufacturers] = useState([])
  useEffect(() => {
    supabase.from('global_products').select('manufacturer').eq('is_active', true)
      .then(({ data }) => {
        const unique = [...new Set((data || []).map(r => r.manufacturer).filter(Boolean))].sort()
        setManufacturers(unique)
      })
  }, [])
  const toggle = (mfr) => {
    if (selected.includes(mfr)) onChange(selected.filter(m => m !== mfr))
    else onChange([...selected, mfr])
  }
  if (!manufacturers.length) return <p className="text-[#8A9AB0] text-xs">Loading manufacturers…</p>
  return (
    <div className="max-h-48 overflow-y-auto border border-[#2a3d55] rounded-lg divide-y divide-[#2a3d55]">
      {manufacturers.map(mfr => (
        <label key={mfr} className="flex items-center gap-3 px-3 py-2 bg-[#0F1C2E] cursor-pointer hover:bg-[#1a2d45] transition-colors">
          <input type="checkbox" checked={selected.includes(mfr)} onChange={() => toggle(mfr)}
            className="w-4 h-4 rounded accent-[#C8622A]" />
          <span className="text-white text-sm">{mfr}</span>
        </label>
      ))}
    </div>
  )
}

// Catalog access picker — shown in org edit settings
function CatalogAccessPicker({ selected, onChange }) {
  const [catalogs, setCatalogs] = useState([]) // [{ slug, label, count }]
  useEffect(() => {
    supabase.from('catalog_products')
      .select('catalog_slug, catalog_label')
      .eq('active', true)
      .then(({ data }) => {
        const map = {}
        ;(data || []).forEach(r => {
          if (!map[r.catalog_slug]) map[r.catalog_slug] = { slug: r.catalog_slug, label: r.catalog_label || r.catalog_slug, count: 0 }
          map[r.catalog_slug].count++
        })
        setCatalogs(Object.values(map).sort((a, b) => a.label.localeCompare(b.label)))
      })
  }, [])
  const toggle = (slug) => {
    if (selected.includes(slug)) onChange(selected.filter(s => s !== slug))
    else onChange([...selected, slug])
  }
  if (!catalogs.length) return null
  return (
    <div>
      <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Product Catalogs</p>
      <p className="text-[#8A9AB0] text-xs mb-2">Enable manufacturer price sheet catalogs this org can search. Disabled catalogs are completely hidden.</p>
      <div className="border border-[#2a3d55] rounded-lg divide-y divide-[#2a3d55] overflow-hidden">
        {catalogs.map(cat => (
          <label key={cat.slug} className="flex items-center justify-between px-3 py-2.5 bg-[#0F1C2E] cursor-pointer hover:bg-[#1a2d45] transition-colors">
            <div>
              <span className="text-white text-sm">{cat.label}</span>
              <span className="text-[#8A9AB0] text-xs ml-2">({cat.count.toLocaleString()} products)</span>
            </div>
            <button onClick={() => toggle(cat.slug)}
              className={`relative inline-flex items-center w-11 h-6 rounded-full transition-colors ${selected.includes(cat.slug) ? 'bg-[#C8622A]' : 'bg-[#4B5563]'}`}>
              <span className={`inline-block w-4 h-4 rounded-full bg-white shadow transition-transform ${selected.includes(cat.slug) ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </label>
        ))}
      </div>
    </div>
  )
}

// Catalogs tab — import and manage global manufacturer price sheet catalogs
function CatalogsTab() {
  const [catalogs, setCatalogs] = useState([]) // [{ slug, label, count, updated }]
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [importForm, setImportForm] = useState({ slug: '', label: '' })
  const [importResult, setImportResult] = useState(null)
  const [importError, setImportError] = useState(null)
  const [showImportForm, setShowImportForm] = useState(false)
  const [deleting, setDeleting] = useState(null)

  useEffect(() => { fetchCatalogs() }, [])

  const fetchCatalogs = async () => {
    setLoading(true)
    const { data } = await supabase.from('catalog_products').select('catalog_slug, catalog_label, created_at').eq('active', true)
    const map = {}
    ;(data || []).forEach(r => {
      if (!map[r.catalog_slug]) map[r.catalog_slug] = { slug: r.catalog_slug, label: r.catalog_label || r.catalog_slug, count: 0, updated: r.created_at }
      map[r.catalog_slug].count++
      if (r.created_at > map[r.catalog_slug].updated) map[r.catalog_slug].updated = r.created_at
    })
    setCatalogs(Object.values(map).sort((a, b) => a.label.localeCompare(b.label)))
    setLoading(false)
  }

  const handleFile = async (e) => {
    const file = e.target.files[0]; if (!file) return
    if (!importForm.slug.trim() || !importForm.label.trim()) { setImportError('Enter a catalog slug and label first.'); return }
    setImporting(true); setImportError(null); setImportResult(null)
    try {
      const XLSX = await import('xlsx')
      const data = await file.arrayBuffer()
      const wb = XLSX.read(data)
      const sheetName = wb.SheetNames.find(n => n.trim() === 'HVA Pricelist') || wb.SheetNames[0]
      const ws = wb.Sheets[sheetName]

      // Find the actual header row — scan raw rows until we hit one containing known column names
      const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
      const headerRowIdx = raw.findIndex(row =>
        row.some(cell => ['Item #', 'Category', 'Part Number', 'Part #', 'Model Name', 'Item Type'].includes(String(cell).trim()))
      )
      const rows = headerRowIdx >= 0
        ? XLSX.utils.sheet_to_json(ws, { defval: '', range: headerRowIdx })
        : XLSX.utils.sheet_to_json(ws, { defval: '' })

      const items = rows.map(r => {
        // "Item #" / "Item Type" = Hanwha pricebook column names
        const partNumber = String(r['Item #'] || r['Part Number'] || r['Part #'] || r['part_number'] || r['SKU'] || r['sku'] || '').trim()
        const modelName = String(r['Item Type'] || r['Model Name'] || r['Model'] || r['Item Name'] || r['item_name'] || r['Name'] || '').trim()
        const description = String(r['Description'] || r['Sales Description'] || r['description'] || '').trim() || null
        // Fuzzy MSRP lookup — catches "MSRP", "MSRP ", "MSRP (USD)", etc.
        const msrpKey = Object.keys(r).find(k => k.trim().toUpperCase().startsWith('MSRP') || k.trim() === 'List Price' || k.trim() === 'Price')
        const msrpRaw = msrpKey ? r[msrpKey] : ''
        const msrp = parseFloat(String(msrpRaw).replace(/[$,\s]/g, '')) || null
        const category = String(r['Category'] || r['category'] || '').trim()
        const manufacturer = String(r['Manufacturer'] || r['manufacturer'] || r['Brand'] || importForm.label || '').trim()
        const unit = String(r['Unit'] || r['unit'] || 'ea').trim() || 'ea'
        return { catalog_slug: importForm.slug.trim(), catalog_label: importForm.label.trim(), manufacturer, part_number: partNumber, model_name: modelName, description, msrp, category, unit, active: true }
      }).filter(r => r.part_number || r.model_name)

      if (items.length === 0) { setImportError('No valid rows found. Make sure Part Number or Model Name column exists.'); setImporting(false); return }

      // Fetch existing items for this slug so we can UPDATE in place (preserves IDs → dealer pricing links stay intact)
      const { data: existing } = await supabase.from('catalog_products').select('id, part_number').eq('catalog_slug', importForm.slug.trim())
      const existingMap = {}
      ;(existing || []).forEach(e => { if (e.part_number) existingMap[e.part_number] = e.id })

      const toInsert = [], toUpdate = []
      items.forEach(item => {
        const existingId = item.part_number ? existingMap[item.part_number] : null
        if (existingId) toUpdate.push({ id: existingId, ...item })
        else toInsert.push(item)
      })

      const BATCH = 500
      for (let i = 0; i < toInsert.length; i += BATCH) {
        await supabase.from('catalog_products').insert(toInsert.slice(i, i + BATCH))
      }
      for (let i = 0; i < toUpdate.length; i += BATCH) {
        await Promise.all(toUpdate.slice(i, i + BATCH).map(({ id, ...fields }) =>
          supabase.from('catalog_products').update(fields).eq('id', id)
        ))
      }
      setImportResult({ added: toInsert.length, updated: toUpdate.length, slug: importForm.slug.trim() })
      setImportForm({ slug: '', label: '' })
      setShowImportForm(false)
      fetchCatalogs()
    } catch (err) { setImportError(err.message) }
    setImporting(false)
  }

  const deleteCatalog = async (slug) => {
    if (!window.confirm(`Delete all products in catalog "${slug}"? This cannot be undone.`)) return
    setDeleting(slug)
    await supabase.from('catalog_products').delete().eq('catalog_slug', slug)
    setDeleting(null)
    fetchCatalogs()
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-white font-bold text-lg">Manufacturer Catalogs</h3>
          <p className="text-[#8A9AB0] text-sm mt-0.5">Global price sheet catalogs — enabled per org, MSRP only, dealers add their own distrib pricing</p>
        </div>
        <button onClick={() => setShowImportForm(v => !v)}
          className="bg-[#C8622A] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
          {showImportForm ? 'Cancel' : '+ Import Catalog'}
        </button>
      </div>

      {importResult && <p className="text-green-400 text-sm">{importResult.added} added · {importResult.updated} updated in "{importResult.slug}"</p>}
      {importError && <p className="text-red-400 text-sm">{importError}</p>}

      {showImportForm && (
        <div className="bg-[#1a2d45] rounded-xl p-5 space-y-4 border border-[#2a3d55]">
          <p className="text-white font-semibold text-sm">Import Price Sheet</p>
          <p className="text-[#8A9AB0] text-xs">Upload a CSV or Excel file. Expected columns: Part Number, Model Name / Description, MSRP / List Price, Category, Manufacturer (optional). Importing replaces the entire catalog for that slug.</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[#8A9AB0] text-xs mb-1 block">Catalog Slug <span className="text-[#C8622A]">*</span></label>
              <input type="text" placeholder="e.g. hanwha_step" value={importForm.slug}
                onChange={e => setImportForm(p => ({ ...p, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))}
                className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
              <p className="text-[#8A9AB0] text-xs mt-1">Lowercase letters, numbers, underscores only</p>
            </div>
            <div>
              <label className="text-[#8A9AB0] text-xs mb-1 block">Display Name <span className="text-[#C8622A]">*</span></label>
              <input type="text" placeholder="e.g. Hanwha Step Partner" value={importForm.label}
                onChange={e => setImportForm(p => ({ ...p, label: e.target.value }))}
                className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
            </div>
          </div>
          <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${importing ? 'bg-[#2a3d55] text-[#8A9AB0] opacity-50 pointer-events-none' : 'bg-[#2a3d55] text-white hover:bg-[#3a4d65]'}`}>
            {importing ? 'Importing…' : '📂 Choose File (CSV / Excel)'}
            <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="hidden" disabled={importing} />
          </label>
        </div>
      )}

      {loading ? <p className="text-[#8A9AB0]">Loading…</p> : catalogs.length === 0 ? (
        <div className="bg-[#1a2d45] rounded-xl p-10 text-center border border-[#2a3d55]">
          <p className="text-[#8A9AB0]">No catalogs yet. Import a price sheet to get started.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {catalogs.map(cat => (
            <div key={cat.slug} className="bg-[#1a2d45] rounded-xl p-4 border border-[#2a3d55] flex items-center justify-between">
              <div>
                <p className="text-white font-semibold">{cat.label}</p>
                <p className="text-[#8A9AB0] text-xs mt-0.5">
                  Slug: <span className="font-mono text-[#C8622A]">{cat.slug}</span> · {cat.count.toLocaleString()} products · Updated {new Date(cat.updated).toLocaleDateString()}
                </p>
              </div>
              <div className="flex gap-2">
                <label className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${importing ? 'opacity-50 pointer-events-none' : 'bg-[#2a3d55] text-[#8A9AB0] hover:text-white'}`}>
                  Re-import
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={async (e) => {
                    setImportForm({ slug: cat.slug, label: cat.label })
                    await handleFile(e)
                  }} className="hidden" disabled={importing} />
                </label>
                <button onClick={() => deleteCatalog(cat.slug)} disabled={deleting === cat.slug}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors disabled:opacity-50">
                  {deleting === cat.slug ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Edge functions put the real reason in the response body; supabase-js only says "non-2xx status code"
async function fnErrorText(error) {
  try {
    const body = await error?.context?.json?.()
    if (body?.error) return body.error
  } catch { /* not JSON */ }
  return error?.message || 'Unknown error'
}

export default function SuperAdmin() {
  const [orgs, setOrgs] = useState([])
  const [profiles, setProfiles] = useState([])
  const [saUsers, setSaUsers] = useState([])
  const [requests, setRequests] = useState([])
  const [roadmapItems, setRoadmapItems] = useState([])
  const [embedUsage, setEmbedUsage] = useState({})
  const [loading, setLoading] = useState(true)
  const [activeTab,      setActiveTab]      = useState('requests')
  const [orgDetailTab,   setOrgDetailTab]   = useState('overview')
  const [showImport,     setShowImport]     = useState(false)
  const [productCount,   setProductCount]   = useState(0)
  const [editingBilling, setEditingBilling] = useState(null)
  const [billingForm, setBillingForm] = useState(emptyBillingForm)
  const [billingSaved, setBillingSaved] = useState(null)
  const [editingOrg, setEditingOrg] = useState(null)
  const [orgForm, setOrgForm] = useState({})
  const [unauthorized, setUnauthorized] = useState(false)
  const [stripeModal, setStripeModal] = useState(null)
  const [stripeData, setStripeData] = useState(null)
  const [stripeDataLoading, setStripeDataLoading] = useState(false)
  const [stripeDataError, setStripeDataError] = useState(null)
  const [stripeForm, setStripeForm] = useState({ plan: 'Early Adopter', qboAddon: false })
  const [creatingSubscription, setCreatingSubscription] = useState(false)
  const [stripeResult, setStripeResult] = useState(null)
  const [updateAmountOpen, setUpdateAmountOpen] = useState(false)
  const [updateAmountForm, setUpdateAmountForm] = useState({ amount: '', interval: 'year', planName: '', proration: 'none' })
  const [updatingAmount, setUpdatingAmount] = useState(false)
  const [updateAmountResult, setUpdateAmountResult] = useState(null)
  const [deleteModal, setDeleteModal] = useState(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deletingOrg, setDeletingOrg] = useState(false)

  // New state
  const [allProposals, setAllProposals] = useState([])
  const [allClients, setAllClients] = useState([])
  const [aiUsageSummary, setAiUsageSummary] = useState({ total: 0, byOrg: [] })
  const [expandedOrg, setExpandedOrg] = useState(null)
  const [selectedOrg, setSelectedOrg] = useState(null)
  const [orgNotes, setOrgNotes] = useState({})
  const [savingNote, setSavingNote] = useState(null)
  const [noteSaved, setNoteSaved] = useState(null)
  const [orgDetail, setOrgDetail] = useState({})
  const [loadingDetail, setLoadingDetail] = useState(null)
  const [orgSearch, setOrgSearch] = useState('')
  const [metricsSortBy, setMetricsSortBy] = useState('health')
  const [codeQuery, setCodeQuery] = useState('')
  const [codeResult, setCodeResult] = useState(null)
  const [codeLookupLoading, setCodeLookupLoading] = useState(false)
  const [codeError, setCodeError] = useState(null)

  const [editingBillingAddress, setEditingBillingAddress] = useState(null) // orgId
  const [billingAddressForm, setBillingAddressForm] = useState({})
  const [savingBillingAddress, setSavingBillingAddress] = useState(false)

  // Password gate
  const [passwordInput, setPasswordInput] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordChecking, setPasswordChecking] = useState(false)
  // The SA password lives in memory only (never browser storage) — a refresh asks for it again.
  const saPasswordRef = useRef('')
  const [unlocked, setUnlocked] = useState(false)
  // Clean up the password older versions left in session storage.
  useEffect(() => { sessionStorage.removeItem('sa_password'); sessionStorage.removeItem('sa_unlocked') }, [])

  // SA Users tab state
  const [saUserEmail, setSaUserEmail] = useState('')
  const [saUserMsg, setSaUserMsg] = useState('')
  const [saUserWorking, setSaUserWorking] = useState(false)

  const navigate = useNavigate()

  const getSaPassword = () => saPasswordRef.current

  const handleUnlock = async () => {
    if (!passwordInput.trim()) return
    setPasswordChecking(true)
    setPasswordError('')
    const result = await supabase.functions.invoke('superadmin-get-data', {
      body: { sa_password: passwordInput.trim(), probe: true }
    })
    if (result.error || result.data?.error) {
      setPasswordError('Incorrect password.')
      setPasswordChecking(false)
      return
    }
    saPasswordRef.current = passwordInput.trim()
    setPasswordInput('')
    setUnlocked(true)
    setPasswordChecking(false)
  }

  useEffect(() => { if (unlocked) fetchData() }, [unlocked])

  const fetchData = async () => {
    const saPassword = getSaPassword()
    const month = new Date().toISOString().slice(0, 7)
    const [
      { data: orgsData },
      { data: requestsData },
      { data: proposalsData },
      { data: clientsData },
      { data: aiUsageData },
      profilesResult,
    ] = await Promise.all([
      supabase.from('organizations').select('*').order('created_at', { ascending: false }),
      supabase.from('access_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('proposals').select('id, org_id, created_at, status, proposal_value, proposal_name').order('created_at', { ascending: false }),
      supabase.from('clients').select('id, org_id'),
      supabase.from('ai_usage').select('org_id, request_count').eq('month', month),
      supabase.functions.invoke('superadmin-get-data', { body: { sa_password: saPassword } }),
    ])

    if (profilesResult?.data?.error === 'Invalid password') {
      saPasswordRef.current = ''
      setUnlocked(false)
      setLoading(false)
      return
    }

    const profilesData = profilesResult?.data?.profiles || []

    const orgsResult = orgsData || []
    setOrgs(orgsResult)
    setProfiles(profilesData)
    setSaUsers(profilesResult?.data?.sa_users || [])
    setRequests(requestsData || [])
    setAllProposals(proposalsData || [])
    setAllClients(clientsData || [])
    const usageRows = aiUsageData || []
    setAiUsageSummary({
      total: usageRows.reduce((s, r) => s + (r.request_count || 0), 0),
      byOrg: usageRows.sort((a, b) => b.request_count - a.request_count),
    })
    setRoadmapItems(profilesResult?.data?.roadmap_items || [])
    setEmbedUsage(profilesResult?.data?.embed_usage || {})

    const notesMap = {}
    for (const org of orgsResult) {
      if (org.superadmin_notes) notesMap[org.id] = org.superadmin_notes
    }
    setOrgNotes(notesMap)
    setLoading(false)
  }

  const fetchOrgDetail = async (orgId) => {
    if (orgDetail[orgId]) return // already cached
    setLoadingDetail(orgId)
    const month = new Date().toISOString().slice(0, 7)
    const [{ data: activities }, { data: aiUsage }] = await Promise.all([
      supabase.from('activities').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(8),
      supabase.from('ai_usage').select('request_count').eq('org_id', orgId).eq('month', month).maybeSingle(),
    ])
    setOrgDetail(prev => ({ ...prev, [orgId]: { activities: activities || [], aiUsageThisMonth: aiUsage?.request_count ?? 0 } }))
    setLoadingDetail(null)
  }

  const fetchStripeData = async (orgId) => {
    setStripeDataLoading(true)
    setStripeData(null)
    setStripeDataError(null)
    const { data, error } = await supabase.functions.invoke('stripe-get-subscription', { body: { orgId } })
    if (error) {
      console.error('stripe-get-subscription error:', error)
      setStripeDataError(error.message || 'Failed to load Stripe data')
    } else if (data?.error) {
      setStripeDataError(data.error)
    } else {
      setStripeData(data)
    }
    setStripeDataLoading(false)
  }

  const toggleExpandedOrg = (orgId) => {
    if (expandedOrg === orgId) {
      setExpandedOrg(null)
    } else {
      setExpandedOrg(orgId)
      fetchOrgDetail(orgId)
    }
  }

  const saveOrgNote = async (orgId) => {
    setSavingNote(orgId)
    await supabase.from('organizations').update({ superadmin_notes: orgNotes[orgId] || '' }).eq('id', orgId)
    setSavingNote(null)
    setNoteSaved(orgId)
    setTimeout(() => setNoteSaved(n => n === orgId ? null : n), 2000)
  }


  const lookupSupportCode = async () => {
    const q = codeQuery.trim().toLowerCase()
    if (q.length !== 8) return
    setCodeLookupLoading(true)
    setCodeError(null)
    setCodeResult(null)
    const { data, error } = await supabase.rpc('lookup_by_support_code', { code: q })
    setCodeLookupLoading(false)
    if (error || !data?.length) { setCodeError('No account found with that code.'); return }
    const row = data[0]
    setCodeResult({ ...row, organizations: { name: row.org_name, billing_status: row.billing_status } })
  }

  const getOrgHealth = (orgId) => {
    const orgMembers = profiles.filter(p => p.org_id === orgId)
    const lastLogin = orgMembers.reduce((max, m) => m.last_login && new Date(m.last_login) > max ? new Date(m.last_login) : max, new Date(0))
    if (lastLogin.getTime() === 0) return { label: 'No activity', dot: 'bg-gray-500', labelColor: 'text-[#8A9AB0]', status: 'silent' }
    const days = Math.floor((Date.now() - lastLogin) / 86400000)
    if (days < 7) return { label: `Active ${days}d ago`, dot: 'bg-green-400', labelColor: 'text-green-400', status: 'active' }
    if (days < 30) return { label: `${days}d ago`, dot: 'bg-yellow-400', labelColor: 'text-yellow-400', status: 'moderate' }
    return { label: `Inactive ${days}d ago`, dot: 'bg-red-400', labelColor: 'text-red-400', status: 'inactive' }
  }

  const getOrgStats = (orgId) => {
    const props = allProposals.filter(p => p.org_id === orgId)
    const last30 = props.filter(p => new Date(p.created_at) > new Date(Date.now() - 30 * 86400000))
    const won = props.filter(p => p.status === 'Won')
    return {
      total: props.length,
      last30: last30.length,
      clients: allClients.filter(c => c.org_id === orgId).length,
      won: won.length,
      wonValue: won.reduce((s, p) => s + (p.proposal_value || 0), 0),
      recentProps: props.slice(0, 5),
    }
  }

  const getOrgProfiles = (orgId) => profiles.filter(p => p.org_id === orgId)
  const getOrgAdmin = (orgId) => profiles.find(p => p.org_id === orgId && p.org_role === 'admin')

  const approveRequest = async (request) => {
    try {
      const { data, error } = await supabase.functions.invoke('approve-request', {
        body: { requestId: request.id, fullName: request.full_name, email: request.email, companyName: request.company_name, sa_password: getSaPassword() }
      })
      if (error) {
        // The function's own message is in the response body; error.message is just "non-2xx"
        const status = error.context?.status
        const detail = await error.context?.json?.().then(b => b?.error || b?.msg || b?.message).catch(() => null)
        alert('Error approving request: ' + (detail || error.message) + (status === 401 && !detail ? ' (your login session expired: reload the page and sign in again)' : ''))
      } else if (data?.success) {
        if (data.emailSent === false) alert(`Account created, but the welcome email didn't send. Have ${request.email} use "Forgot password" on the login page.`)
        fetchData()
      } else alert('Error approving request: ' + (data?.error || 'Unknown error'))
    } catch (err) {
      alert('Error approving request: ' + err.message)
    }
  }

  const rejectRequest = async (requestId) => {
    if (!window.confirm('Reject this request?')) return
    await supabase.from('access_requests').update({ status: 'rejected' }).eq('id', requestId)
    fetchData()
  }

  const suspendOrg = async (orgId) => {
    if (!window.confirm('Suspend this organization?')) return
    await supabase.from('organizations').update({ status: 'suspended' }).eq('id', orgId)
    fetchData()
  }

  const reactivateOrg = async (orgId) => {
    await supabase.from('organizations').update({ status: 'active' }).eq('id', orgId)
    fetchData()
  }

  const deleteOrg = async () => {
    if (!deleteModal || deleteConfirmText !== deleteModal.name) return
    setDeletingOrg(true)
    try {
      const { data, error } = await supabase.functions.invoke('delete-org-users', {
        body: { orgId: deleteModal.id },
      })
      if (error) throw new Error(await fnErrorText(error))
      if (data?.error) throw new Error(data.error)

      const deletedId = deleteModal.id
      setDeleteModal(null)
      setDeleteConfirmText('')
      setOrgs(prev => prev.filter(o => o.id !== deletedId))
      setAllProposals(prev => prev.filter(p => p.org_id !== deletedId))
      setAllClients(prev => prev.filter(c => c.org_id !== deletedId))
    } catch (err) {
      alert('Error deleting org: ' + err.message)
    }
    setDeletingOrg(false)
  }

  const startEditingOrg = (org) => {
    setEditingOrg(org.id)
    setOrgForm({
      name: org.name || '',
      org_type: org.org_type || 'integrator',
      feature_proposals:      org.feature_proposals !== false,
      feature_crm:            org.feature_crm            || false,
      feature_send_proposal:  org.feature_send_proposal  || false,
      feature_ai_email:       org.feature_ai_email       || false,
      feature_ai_agent:       org.feature_ai_agent       || false,
      feature_purchase_orders: org.feature_purchase_orders !== false,
      feature_invoices:       org.feature_invoices !== false,
      feature_ai_bom:         org.feature_ai_bom         || false,
      feature_site_photos:    org.feature_site_photos !== false,
      feature_drawing_tool:   org.feature_drawing_tool   || false,
      feature_designer_only:  org.feature_designer_only  || false,
      feature_spec_reader:    org.feature_spec_reader    || false,
      feature_drawing_reader: org.feature_drawing_reader || false,
      feature_api:            org.feature_api            || false,
      feature_embed:          org.feature_embed          || false,
      feature_regions:           org.feature_regions           || false,
      feature_compliance_fields: org.feature_compliance_fields || false,
      feature_inventory: org.feature_inventory || false,
      designer_allowed_manufacturers: org.designer_allowed_manufacturers || null,
      designer_enabled_industries: org.designer_enabled_industries || [],
      enabled_catalogs: org.enabled_catalogs || [],
    })
  }

  const saveOrgSettings = async (orgId) => {
    // Turning an org into a manufacturer starts it on the Clean quote layout, unless it already picked a non-default style
    const prevOrg = orgs.find(o => o.id === orgId)
    const startClean = orgForm.org_type === 'manufacturer' && prevOrg?.org_type !== 'manufacturer'
      && (!prevOrg?.pdf_header_style || prevOrg.pdf_header_style === 'compact')
    const { error } = await supabase.from('organizations').update({
      name: orgForm.name || undefined,
      org_type: orgForm.org_type,
      ...(startClean ? { pdf_header_style: 'clean' } : {}),
      designer_allowed_manufacturers: orgForm.designer_allowed_manufacturers?.length ? orgForm.designer_allowed_manufacturers : null,
      designer_enabled_industries: orgForm.designer_enabled_industries?.length ? orgForm.designer_enabled_industries : null,
      enabled_catalogs: orgForm.enabled_catalogs?.length ? orgForm.enabled_catalogs : [],
    }).eq('id', orgId)
    if (error) { alert('Save failed: ' + error.message); return }
    setEditingOrg(null)
    fetchData()
  }

  const toggleFeatureFlag = async (orgId, key, currentValue) => {
    const newValue = !currentValue
    const { error } = await supabase.from('organizations').update({ [key]: newValue }).eq('id', orgId)
    if (error) { alert('Save failed: ' + error.message); return }
    setOrgs(prev => prev.map(o => o.id === orgId ? { ...o, [key]: newValue } : o))
    setOrgForm(prev => ({ ...prev, [key]: newValue }))
  }

  const startEditingBilling = (org) => {
    setEditingBilling(org.id)
    setBillingForm({
      plan: org.plan || 'Trial',
      billing_status: org.billing_status || 'trial',
      monthly_rate: org.monthly_rate || 0,
      trial_ends_at: org.trial_ends_at ? new Date(org.trial_ends_at).toISOString().split('T')[0] : '',
      preferred_payment_method: org.preferred_payment_method || 'ACH',
    })
  }

  const updateBilling = async (orgId) => {
    const { error } = await supabase.from('organizations').update({
      plan: billingForm.plan,
      billing_status: billingForm.billing_status,
      monthly_rate: parseFloat(billingForm.monthly_rate) || 0,
      trial_ends_at: billingForm.trial_ends_at || null,
      preferred_payment_method: billingForm.preferred_payment_method || 'ACH',
    }).eq('id', orgId)
    if (!error) {
      setBillingSaved(orgId)
      setTimeout(() => setBillingSaved(null), 3000)
      fetchData()
      fetchOrgDetail(orgId)
    }
  }

  const openStripeModal = (org) => {
    const admin = getOrgAdmin(org.id)
    setStripeModal({ org, admin })
    const defaultStartDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    const currentPlan = org.plan && org.plan !== 'Trial' && org.plan !== 'QuickBooks Add-on' ? org.plan : 'Early Adopter'
    const isAnnual = currentPlan.includes('Annual')
    setStripeForm({
      plan: isAnnual ? currentPlan.replace(' Annual', '') : currentPlan,
      billing_interval: isAnnual ? 'annual' : 'monthly',
      qboAddon: org.quickbooks_addon || false,
      email: admin?.email || '',
      address_line1: org.bill_to_address || admin?.bill_to_address || admin?.ship_to_address || '',
      address_city:  org.bill_to_city    || admin?.bill_to_city    || admin?.ship_to_city    || '',
      address_state: org.bill_to_state   || admin?.bill_to_state   || admin?.ship_to_state   || '',
      address_zip:   org.bill_to_zip     || admin?.bill_to_zip     || admin?.ship_to_zip     || '',
      address_country: 'US',
      days_until_due: 30,
      preferred_payment_method: org.preferred_payment_method || 'ACH',
      service_start_date: defaultStartDate,
    })
    setStripeResult(null)
  }

  const createSubscription = async () => {
    if (!stripeModal) return
    if (!stripeForm.email) { setStripeResult({ success: false, message: 'A billing email is required.' }); return }
    setCreatingSubscription(true)
    setStripeResult(null)
    try {
      const { data: result, error } = await supabase.functions.invoke('stripe-create-subscription', {
        body: { orgId: stripeModal.org.id, orgName: stripeModal.org.name, adminEmail: stripeForm.email || '', plan: stripeForm.billing_interval === 'annual' ? `${stripeForm.plan} Annual` : stripeForm.plan, billingInterval: stripeForm.billing_interval || 'monthly', serviceStartDate: stripeForm.service_start_date || null, qboAddon: stripeForm.qboAddon, daysUntilDue: stripeForm.days_until_due ?? 30, preferredPaymentMethod: stripeForm.preferred_payment_method || 'ACH', address: { line1: stripeForm.address_line1 || '', city: stripeForm.address_city || '', state: stripeForm.address_state || '', postal_code: stripeForm.address_zip || '', country: stripeForm.address_country || 'US' } }
      })
      if (error) setStripeResult({ success: false, message: error.message })
      else if (result?.error) setStripeResult({ success: false, message: result.error })
      else {
        setStripeResult({ success: true, message: `Subscription created! Invoice sent. Closing...` })
        fetchData()
        fetchStripeData(stripeModal.org.id)
        setTimeout(() => { setStripeModal(null); setStripeResult(null) }, 2000)
      }
    } catch (err) {
      setStripeResult({ success: false, message: err.message })
    }
    setCreatingSubscription(false)
  }

  const updateSubscriptionAmount = async (orgId) => {
    const dollars = parseFloat(updateAmountForm.amount)
    if (!dollars || dollars <= 0) { setUpdateAmountResult({ success: false, message: 'Enter a valid dollar amount.' }); return }
    setUpdatingAmount(true)
    setUpdateAmountResult(null)
    try {
      const { data, error } = await supabase.functions.invoke('stripe-update-subscription', {
        body: {
          orgId,
          newAmountDollars: dollars,
          interval: updateAmountForm.interval,
          planName: updateAmountForm.planName || undefined,
          proration: updateAmountForm.proration,
        }
      })
      if (error) setUpdateAmountResult({ success: false, message: error.message })
      else if (data?.error) setUpdateAmountResult({ success: false, message: data.error })
      else {
        setUpdateAmountResult({ success: true, message: 'Subscription updated!' })
        fetchStripeData(orgId)
        setTimeout(() => { setUpdateAmountOpen(false); setUpdateAmountResult(null); setUpdateAmountForm({ amount: '', interval: 'year', planName: '', proration: 'none' }) }, 2000)
      }
    } catch (err) {
      setUpdateAmountResult({ success: false, message: err.message })
    }
    setUpdatingAmount(false)
  }

  const getPlanInfo = (planName) => PLANS.find(p => p.name === planName) || PLANS[0]

  const getBillingStatusColor = (status) => {
    if (status === 'active') return 'bg-green-500/20 text-green-400'
    if (status === 'trial') return 'bg-yellow-500/20 text-yellow-400'
    if (status === 'pending') return 'bg-blue-500/20 text-blue-400'
    if (status === 'past_due') return 'bg-red-500/20 text-red-400'
    if (status === 'cancelled') return 'bg-[#2a3d55] text-[#8A9AB0]'
    return 'bg-[#2a3d55] text-[#8A9AB0]'
  }

  const getOrgTypeColor = (type) => {
    if (type === 'manufacturer') return 'bg-purple-500/20 text-purple-400'
    if (type === 'distributor') return 'bg-blue-500/20 text-blue-400'
    return 'bg-[#C8622A]/20 text-[#C8622A]'
  }

  const getProposalStatusColor = (status) => {
    if (status === 'Won') return 'bg-green-500/20 text-green-400'
    if (status === 'Lost') return 'bg-red-500/20 text-red-400'
    if (status === 'Sent') return 'bg-blue-500/20 text-blue-400'
    if (status === 'Draft') return 'bg-[#2a3d55] text-[#8A9AB0]'
    return 'bg-yellow-500/20 text-yellow-400'
  }

  const healthSortOrder = { active: 0, moderate: 1, inactive: 2, silent: 3 }

  const getSortedOrgsForMetrics = () => {
    return [...orgs].sort((a, b) => {
      if (metricsSortBy === 'health') {
        const ha = getOrgHealth(a.id)
        const hb = getOrgHealth(b.id)
        return (healthSortOrder[ha.status] ?? 4) - (healthSortOrder[hb.status] ?? 4)
      }
      if (metricsSortBy === 'proposals') return getOrgStats(b.id).total - getOrgStats(a.id).total
      if (metricsSortBy === 'last30') return getOrgStats(b.id).last30 - getOrgStats(a.id).last30
      if (metricsSortBy === 'clients') return getOrgStats(b.id).clients - getOrgStats(a.id).clients
      if (metricsSortBy === 'wonValue') return getOrgStats(b.id).wonValue - getOrgStats(a.id).wonValue
      if (metricsSortBy === 'users') return getOrgProfiles(b.id).length - getOrgProfiles(a.id).length
      if (metricsSortBy === 'name') return a.name.localeCompare(b.name)
      return 0
    })
  }

  const metricsRowColor = (status) => {
    if (status === 'active') return 'border-green-500/20 hover:bg-green-500/5'
    if (status === 'moderate') return 'border-yellow-500/20 hover:bg-yellow-500/5'
    if (status === 'inactive') return 'border-red-500/20 hover:bg-red-500/5'
    return 'border-[#2a3d55] hover:bg-[#2a3d55]/30'
  }

  const pendingRequests = requests.filter(r => r.status === 'pending')
  const mrr = orgs.filter(o => o.billing_status === 'active').reduce((sum, o) => sum + (parseFloat(o.monthly_rate) || 0), 0)
  const arr = Math.round(orgs.filter(o => o.billing_status === 'active').reduce((sum, o) => sum + planARR(o.plan, o.monthly_rate), 0))
  const activeOrgs = orgs.filter(o => o.billing_status === 'active').length
  const trialOrgs = orgs.filter(o => o.billing_status === 'trial').length
  const pendingOrgs = orgs.filter(o => o.billing_status === 'pending').length
  const pastDueOrgs = orgs.filter(o => o.billing_status === 'past_due').length

  if (!unlocked) return (
    <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center">
      <div className="bg-[#1a2d45] rounded-2xl p-8 w-full max-w-sm shadow-2xl">
        <div className="text-center mb-6">
          <h1 className="text-white text-2xl font-bold mb-1">ForgePt<span className="text-[#C8622A]">.</span></h1>
          <span className="bg-red-500/20 text-red-400 text-xs px-2 py-1 rounded-full font-semibold">Super Admin</span>
          <p className="text-[#8A9AB0] text-sm mt-3">Enter your admin password to continue</p>
        </div>
        <div className="space-y-3">
          <input
            type="password"
            value={passwordInput}
            onChange={e => { setPasswordInput(e.target.value); setPasswordError('') }}
            onKeyDown={e => e.key === 'Enter' && handleUnlock()}
            placeholder="Password"
            className="w-full bg-[#0F1C2E] border border-[#2a3d55] text-white rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[#C8622A]"
            autoFocus
          />
          {passwordError && <p className="text-red-400 text-xs">{passwordError}</p>}
          <button
            onClick={handleUnlock}
            disabled={passwordChecking || !passwordInput.trim()}
            className="w-full bg-[#C8622A] hover:bg-[#C8622A]/80 disabled:opacity-50 text-white font-semibold py-3 rounded-lg text-sm transition-colors"
          >
            {passwordChecking ? 'Verifying…' : 'Unlock'}
          </button>
          <button onClick={() => navigate('/')} className="w-full text-[#8A9AB0] hover:text-white text-sm py-2 transition-colors">
            ← Back to App
          </button>
        </div>
      </div>
    </div>
  )

  if (unauthorized) return (
    <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center">
      <div className="text-center">
        <p className="text-red-400 text-lg font-bold mb-2">Access Denied</p>
        <p className="text-[#8A9AB0] text-sm mb-4">You don't have permission to view this page.</p>
        <button onClick={() => navigate('/')} className="text-[#C8622A] hover:text-white text-sm transition-colors">← Back to App</button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#0F1C2E]">
      <div className="bg-[#1a2d45] border-b border-[#2a3d55] px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <h1 className="text-white text-xl font-bold">ForgePt<span className="text-[#C8622A]">.</span></h1>
          <span className="bg-red-500/20 text-red-400 text-xs px-2 py-1 rounded-full font-semibold">Super Admin</span>
        </div>
        <button
          onClick={async () => { await supabase.auth.signOut(); navigate('/') }}
          className="text-[#8A9AB0] hover:text-red-400 text-sm transition-colors"
        >
          Sign Out
        </button>
      </div>

      <div className="p-6 space-y-6">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-4">
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">Total Orgs</p><p className="text-white text-2xl font-bold">{orgs.length}</p></div>
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">Total Users</p><p className="text-white text-2xl font-bold">{profiles.length}</p></div>
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">Pending Requests</p><p className="text-yellow-400 text-2xl font-bold">{pendingRequests.length}</p></div>
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">Active Paying</p><p className="text-green-400 text-2xl font-bold">{activeOrgs}</p></div>
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">MRR</p><p className="text-[#C8622A] text-2xl font-bold">${mrr.toLocaleString()}</p></div>
          <div className="bg-[#1a2d45] rounded-xl p-5"><p className="text-[#8A9AB0] text-sm mb-1">AI Requests (mo)</p><p className="text-purple-400 text-2xl font-bold">{aiUsageSummary.total.toLocaleString()}</p></div>
        </div>

        {/* AI Usage breakdown */}
        {aiUsageSummary.byOrg.length > 0 && (
          <div className="bg-[#1a2d45] rounded-xl p-5">
            <p className="text-white font-semibold text-sm mb-3">AI Usage This Month — Top Orgs</p>
            <div className="space-y-2">
              {aiUsageSummary.byOrg.slice(0, 8).map(row => {
                const org = orgs.find(o => o.id === row.org_id)
                const limit = org?.ai_request_limit ?? 1000
                const pct = Math.min(100, Math.round((row.request_count / limit) * 100))
                return (
                  <div key={row.org_id} className="flex items-center gap-3">
                    <p className="text-[#8A9AB0] text-xs w-40 truncate shrink-0">{org?.name || row.org_id}</p>
                    <div className="flex-1 bg-[#0F1C2E] rounded-full h-1.5">
                      <div className="h-1.5 rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: pct > 80 ? '#ef4444' : '#a78bfa' }} />
                    </div>
                    <p className="text-[#8A9AB0] text-xs font-mono w-20 text-right shrink-0">{row.request_count} / {limit}</p>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Support Code Lookup */}
        <div className="bg-[#1a2d45] rounded-xl p-5">
          <div className="flex items-start gap-6">
            <div className="flex-1">
              <p className="text-white font-semibold text-sm mb-1">Support Code Lookup</p>
              <p className="text-[#8A9AB0] text-xs mb-3">Enter the 8-character code from the user's Settings → Support page.</p>
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  maxLength={8}
                  value={codeQuery}
                  onChange={e => { setCodeQuery(e.target.value.toUpperCase().slice(0, 8)); setCodeResult(null); setCodeError(null) }}
                  onKeyDown={e => e.key === 'Enter' && lookupSupportCode()}
                  placeholder="XXXXXXXX"
                  className="w-36 bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm font-mono tracking-widest focus:outline-none focus:border-[#C8622A]"
                />
                <button onClick={lookupSupportCode} disabled={codeLookupLoading || codeQuery.length !== 8}
                  className="bg-[#C8622A] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-40">
                  {codeLookupLoading ? 'Looking up...' : 'Look Up'}
                </button>
                {codeError && <span className="text-red-400 text-sm">{codeError}</span>}
              </div>
            </div>
            {codeResult && (
              <div className="bg-[#0F1C2E] rounded-xl p-4 flex items-center gap-6 min-w-[320px]">
                <div className="flex-1">
                  <p className="text-white font-semibold">{codeResult.full_name}</p>
                  <p className="text-[#8A9AB0] text-xs">{codeResult.email}</p>
                  <p className="text-[#C8622A] text-xs mt-1 font-medium">{codeResult.organizations?.name || codeResult.company_name}</p>
                  {codeResult.organizations?.billing_status && (
                    <span className={`text-xs px-2 py-0.5 rounded-full mt-1 inline-block ${codeResult.organizations.billing_status === 'active' ? 'bg-green-500/20 text-green-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                      {codeResult.organizations.billing_status}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { key: 'requests', label: `Access Requests${pendingRequests.length > 0 ? ` (${pendingRequests.length})` : ''}` },
            { key: 'orgs',     label: 'Organizations' },
            { key: 'billing',  label: `Billing${pastDueOrgs > 0 ? ` (${pastDueOrgs} past due)` : ''}` },
            { key: 'platform', label: 'Platform' },
            { key: 'admin',    label: 'Admin' },
          ].map(t => (
            <button key={t.key} onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${activeTab === t.key ? 'bg-[#C8622A] text-white' : 'bg-[#1a2d45] text-[#8A9AB0] hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Access Requests */}
        {activeTab === 'requests' && (
          <div className="space-y-4">
            {loading ? <p className="text-[#8A9AB0]">Loading...</p> : (
              <>
                {[
                  { key: 'pending', label: 'Pending', color: 'text-yellow-400', border: 'border-yellow-500/20', bg: 'bg-yellow-500/20', emptyMsg: 'No pending requests.' },
                  { key: 'approved', label: 'Approved', color: 'text-green-400', border: 'border-green-500/20', bg: 'bg-green-500/20', emptyMsg: 'No approved requests.' },
                  { key: 'rejected', label: 'Rejected', color: 'text-red-400', border: 'border-red-500/20', bg: 'bg-red-500/20', emptyMsg: 'No rejected requests.' },
                ].map(({ key, label, color, border, bg, emptyMsg }) => {
                  const group = requests.filter(r => r.status === key)
                  return (
                    <div key={key} className="bg-[#1a2d45] rounded-xl overflow-hidden">
                      <div className={`flex items-center gap-3 px-6 py-3 border-b ${border}`}>
                        <h3 className={`font-bold text-sm ${color}`}>{label}</h3>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${bg} ${color}`}>{group.length}</span>
                      </div>
                      {group.length === 0 ? (
                        <p className="text-[#8A9AB0] text-sm px-6 py-4">{emptyMsg}</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-[#2a3d55]">
                                {['Name', 'Email', 'Company', 'Role', 'Notes', 'Date', ...(key === 'pending' ? ['Actions'] : [])].map(h => (
                                  <th key={h} className="text-[#8A9AB0] text-left py-2 px-6 font-normal text-xs">{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {group.map(req => (
                                <tr key={req.id} className="border-b border-[#2a3d55]/30 last:border-0">
                                  <td className="text-white py-3 px-6 font-medium">{req.full_name}</td>
                                  <td className="text-[#8A9AB0] py-3 pr-4">{req.email}</td>
                                  <td className="text-[#8A9AB0] py-3 pr-4">{req.company_name}</td>
                                  <td className="py-3 pr-4">{req.role ? <span className="bg-[#2a3d55] text-white text-xs px-2 py-1 rounded">{req.role}</span> : <span className="text-[#8A9AB0]">—</span>}</td>
                                  <td className="text-[#8A9AB0] py-3 pr-4 max-w-xs truncate">{req.notes || '—'}</td>
                                  <td className="text-[#8A9AB0] py-3 pr-4 whitespace-nowrap">{new Date(req.created_at).toLocaleDateString()}</td>
                                  {key === 'pending' && (
                                    <td className="py-3 px-6">
                                      <div className="flex gap-2">
                                        <button onClick={() => approveRequest(req)} className="bg-green-500/20 text-green-400 px-3 py-1 rounded text-xs font-semibold hover:bg-green-500/30 transition-colors">Approve</button>
                                        <button onClick={() => rejectRequest(req.id)} className="bg-red-500/20 text-red-400 px-3 py-1 rounded text-xs font-semibold hover:bg-red-500/30 transition-colors">Reject</button>
                                      </div>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )
                })}
              </>
            )}
          </div>
        )}

        {/* Organizations */}
        {activeTab === 'orgs' && (
          <div>

          {/* ── Metrics strip ── */}
          {!selectedOrg && (
            <div className="grid grid-cols-6 gap-3 mb-4">
              <div className="bg-[#1a2d45] rounded-xl p-4">
                <p className="text-[#8A9AB0] text-xs mb-1">MRR</p>
                <p className="text-[#C8622A] text-xl font-bold">${Math.round(mrr).toLocaleString()}</p>
              </div>
              <div className="bg-[#1a2d45] rounded-xl p-4">
                <p className="text-[#8A9AB0] text-xs mb-1">ARR</p>
                <p className="text-[#C8622A] text-xl font-bold">${arr.toLocaleString()}</p>
              </div>
              <div className="bg-[#1a2d45] rounded-xl p-4">
                <p className="text-[#8A9AB0] text-xs mb-1">Active</p>
                <p className="text-green-400 text-xl font-bold">{activeOrgs}</p>
              </div>
              <div className="bg-[#1a2d45] rounded-xl p-4">
                <p className="text-[#8A9AB0] text-xs mb-1">Trial</p>
                <p className="text-yellow-400 text-xl font-bold">{trialOrgs}</p>
              </div>
              {pendingOrgs > 0 && (
                <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
                  <p className="text-[#8A9AB0] text-xs mb-1">Pending</p>
                  <p className="text-blue-400 text-xl font-bold">{pendingOrgs}</p>
                </div>
              )}
              {pastDueOrgs > 0 && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4">
                  <p className="text-[#8A9AB0] text-xs mb-1">Past Due</p>
                  <p className="text-red-400 text-xl font-bold">{pastDueOrgs}</p>
                </div>
              )}
              <div className="bg-[#1a2d45] rounded-xl p-4">
                <p className="text-[#8A9AB0] text-xs mb-1">Total Orgs</p>
                <p className="text-white text-xl font-bold">{orgs.length}</p>
              </div>
            </div>
          )}

          {/* ── Org Detail View ── */}
          {selectedOrg ? (() => {
            const org = orgs.find(o => o.id === selectedOrg) || selectedOrg
            const admin = getOrgAdmin(org.id)
            const members = getOrgProfiles(org.id)
            const health = getOrgHealth(org.id)
            const isEditing = editingOrg === org.id
            const status = org.status || 'active'
            return (
              <div className="space-y-4">
                {/* Header */}
                <div className="bg-[#1a2d45] rounded-xl p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <button onClick={() => { setSelectedOrg(null); setEditingOrg(null) }} className="mt-1 text-[#8A9AB0] hover:text-white transition-colors text-sm">← Back</button>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${health.dot}`} />
                          <h3 className="text-white font-bold text-xl">{org.name}</h3>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${getOrgTypeColor(org.org_type || 'integrator')}`}>{org.org_type || 'integrator'}</span>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${status === 'pending' ? 'bg-yellow-500/20 text-yellow-400' : status === 'suspended' ? 'bg-red-500/20 text-red-400' : 'bg-green-500/20 text-green-400'}`}>{status}</span>
                        </div>
                        <p className="text-[#8A9AB0] text-sm mt-1">{admin?.full_name || '—'} · {admin?.email || '—'} · {members.length} user{members.length !== 1 ? 's' : ''}</p>
                      </div>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {status === 'active' && <button onClick={() => suspendOrg(org.id)} className="bg-red-500/20 text-red-400 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-red-500/30 transition-colors">Suspend</button>}
                      {status === 'suspended' && <button onClick={() => reactivateOrg(org.id)} className="bg-green-500/20 text-green-400 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-green-500/30 transition-colors">Reactivate</button>}
                      <button onClick={() => { setDeleteModal(org); setDeleteConfirmText('') }} className="bg-red-900/30 text-red-400 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-red-900/50 transition-colors">Delete</button>
                    </div>
                  </div>
                </div>

                {/* Inner tab bar */}
                <div className="flex gap-2">
                  {[
                    { key: 'overview', label: 'Overview' },
                    { key: 'billing',  label: 'Billing' },
                    { key: 'settings', label: 'Settings' },
                  ].map(t => (
                    <button key={t.key} onClick={() => setOrgDetailTab(t.key)}
                      className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${orgDetailTab === t.key ? 'bg-[#C8622A] text-white' : 'bg-[#1a2d45] text-[#8A9AB0] hover:text-white'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* ── Overview Tab ── */}
                {orgDetailTab === 'overview' && <>

                {/* Customer Information */}
                <div className="bg-[#1a2d45] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Customer Information</p>
                    {editingBillingAddress !== org.id ? (
                      <button onClick={() => {
                        // Scan all members for any who has address data, prioritise admin
                        const billSrc  = members.find(m => m.bill_to_address)
                        const shipSrc  = members.find(m => m.ship_to_address)
                        setEditingBillingAddress(org.id)
                        setBillingAddressForm({
                          bill_to_name:           org.bill_to_name    || admin?.company_name || org.name || '',
                          bill_to_address:        org.bill_to_address || billSrc?.bill_to_address || '',
                          bill_to_city:           org.bill_to_city    || billSrc?.bill_to_city    || '',
                          bill_to_state:          org.bill_to_state   || billSrc?.bill_to_state   || '',
                          bill_to_zip:            org.bill_to_zip     || billSrc?.bill_to_zip     || '',
                          ship_to_address:        org.ship_to_address || shipSrc?.ship_to_address || '',
                          ship_to_city:           org.ship_to_city    || shipSrc?.ship_to_city    || '',
                          ship_to_state:          org.ship_to_state   || shipSrc?.ship_to_state   || '',
                          ship_to_zip:            org.ship_to_zip     || shipSrc?.ship_to_zip     || '',
                          billing_contact_name:   org.billing_contact_name  || '',
                          billing_contact_email:  org.billing_contact_email || '',
                        })
                      }} className="text-[#8A9AB0] hover:text-white text-xs transition-colors">✎ Edit</button>
                    ) : (
                      <div className="flex items-center gap-3">
                        <button onClick={async () => {
                          setSavingBillingAddress(true)
                          const { error: saveErr } = await supabase.from('organizations').update({
                            bill_to_name:           billingAddressForm.bill_to_name  || null,
                            bill_to_address:        billingAddressForm.bill_to_address || null,
                            bill_to_city:           billingAddressForm.bill_to_city   || null,
                            bill_to_state:          billingAddressForm.bill_to_state  || null,
                            bill_to_zip:            billingAddressForm.bill_to_zip    || null,
                            ship_to_address:        billingAddressForm.ship_to_address || null,
                            ship_to_city:           billingAddressForm.ship_to_city   || null,
                            ship_to_state:          billingAddressForm.ship_to_state  || null,
                            ship_to_zip:            billingAddressForm.ship_to_zip    || null,
                            billing_contact_name:   billingAddressForm.billing_contact_name  || null,
                            billing_contact_email:  billingAddressForm.billing_contact_email || null,
                          }).eq('id', org.id)
                          setSavingBillingAddress(false)
                          if (saveErr) { alert('Error saving: ' + saveErr.message); return }
                          setOrgs(prev => prev.map(o => o.id === org.id ? { ...o, ...billingAddressForm } : o))
                          setEditingBillingAddress(null)
                        }} disabled={savingBillingAddress}
                          className="bg-[#C8622A] text-white px-3 py-1 rounded text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                          {savingBillingAddress ? 'Saving…' : 'Save'}
                        </button>
                        <button onClick={() => setEditingBillingAddress(null)} className="text-[#8A9AB0] hover:text-white text-xs transition-colors">Cancel</button>
                      </div>
                    )}
                  </div>

                  {editingBillingAddress === org.id ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Bill To</p>
                        <input type="text" placeholder="Name / Company" value={billingAddressForm.bill_to_name || ''} onChange={e => setBillingAddressForm(p => ({ ...p, bill_to_name: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        <input type="text" placeholder="Street address" value={billingAddressForm.bill_to_address || ''} onChange={e => setBillingAddressForm(p => ({ ...p, bill_to_address: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        <div className="grid grid-cols-3 gap-2">
                          <input type="text" placeholder="City" value={billingAddressForm.bill_to_city || ''} onChange={e => setBillingAddressForm(p => ({ ...p, bill_to_city: e.target.value }))} className="col-span-1 bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                          <input type="text" placeholder="ST" value={billingAddressForm.bill_to_state || ''} onChange={e => setBillingAddressForm(p => ({ ...p, bill_to_state: e.target.value }))} className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                          <input type="text" placeholder="ZIP" value={billingAddressForm.bill_to_zip || ''} onChange={e => setBillingAddressForm(p => ({ ...p, bill_to_zip: e.target.value }))} className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Ship To</p>
                        <input type="text" placeholder="Street address" value={billingAddressForm.ship_to_address || ''} onChange={e => setBillingAddressForm(p => ({ ...p, ship_to_address: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        <div className="grid grid-cols-3 gap-2">
                          <input type="text" placeholder="City" value={billingAddressForm.ship_to_city || ''} onChange={e => setBillingAddressForm(p => ({ ...p, ship_to_city: e.target.value }))} className="col-span-1 bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                          <input type="text" placeholder="ST" value={billingAddressForm.ship_to_state || ''} onChange={e => setBillingAddressForm(p => ({ ...p, ship_to_state: e.target.value }))} className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                          <input type="text" placeholder="ZIP" value={billingAddressForm.ship_to_zip || ''} onChange={e => setBillingAddressForm(p => ({ ...p, ship_to_zip: e.target.value }))} className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Billing Contact</p>
                        <input type="text" placeholder="Name" value={billingAddressForm.billing_contact_name || ''} onChange={e => setBillingAddressForm(p => ({ ...p, billing_contact_name: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                        <input type="email" placeholder="Email" value={billingAddressForm.billing_contact_email || ''} onChange={e => setBillingAddressForm(p => ({ ...p, billing_contact_email: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {/* Bill-to — org level wins, falls back to any member who has one */}
                      {(() => {
                        const src   = members.find(m => m.bill_to_address)
                        const addr  = org.bill_to_address || src?.bill_to_address
                        const city  = org.bill_to_city    || src?.bill_to_city
                        const state = org.bill_to_state   || src?.bill_to_state
                        const zip   = org.bill_to_zip     || src?.bill_to_zip
                        const name  = org.bill_to_name    || src?.company_name
                        return (
                          <div className="bg-[#0F1C2E] rounded-lg p-4 border border-[#2a3d55] space-y-1">
                            <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">Bill To</p>
                            {addr ? (
                              <>
                                {name && <p className="text-white text-sm">{name}</p>}
                                <p className="text-[#8A9AB0] text-xs">{addr}</p>
                                <p className="text-[#8A9AB0] text-xs">{[city, state, zip].filter(Boolean).join(', ')}</p>
                                {!org.bill_to_address && <p className="text-[#4a5d75] text-xs mt-1">From admin profile</p>}
                              </>
                            ) : (
                              <p className="text-[#4a5d75] text-xs">No billing address on file.</p>
                            )}
                          </div>
                        )
                      })()}

                      {/* Ship-to — org level wins, falls back to any member who has one */}
                      {(() => {
                        const src   = members.find(m => m.ship_to_address)
                        const addr  = org.ship_to_address || src?.ship_to_address
                        const city  = org.ship_to_city    || src?.ship_to_city
                        const state = org.ship_to_state   || src?.ship_to_state
                        const zip   = org.ship_to_zip     || src?.ship_to_zip
                        return (
                          <div className="bg-[#0F1C2E] rounded-lg p-4 border border-[#2a3d55] space-y-1">
                            <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">Ship To</p>
                            {addr ? (
                              <>
                                <p className="text-[#8A9AB0] text-xs">{addr}</p>
                                <p className="text-[#8A9AB0] text-xs">{[city, state, zip].filter(Boolean).join(', ')}</p>
                                {!org.ship_to_address && <p className="text-[#4a5d75] text-xs mt-1">From admin profile</p>}
                              </>
                            ) : (
                              <p className="text-[#4a5d75] text-xs">No shipping address on file.</p>
                            )}
                          </div>
                        )
                      })()}

                      {/* Billing Contact */}
                      <div className="bg-[#0F1C2E] rounded-lg p-4 border border-[#2a3d55] space-y-1">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">Billing Contact</p>
                        {org.billing_contact_name || org.billing_contact_email ? (
                          <>
                            {org.billing_contact_name && <p className="text-white text-sm">{org.billing_contact_name}</p>}
                            {org.billing_contact_email && <p className="text-[#8A9AB0] text-xs">{org.billing_contact_email}</p>}
                          </>
                        ) : (
                          <p className="text-[#4a5d75] text-xs">No billing contact on file.</p>
                        )}
                      </div>

                      {/* Account meta */}
                      <div className="bg-[#0F1C2E] rounded-lg p-4 border border-[#2a3d55] space-y-2">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">Account</p>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#8A9AB0] text-xs shrink-0">Joined</span>
                          <span className="text-white text-xs">{org.created_at ? new Date(org.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#8A9AB0] text-xs shrink-0">Payment</span>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${org.preferred_payment_method === 'Credit Card' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-blue-500/20 text-blue-400'}`}>
                            {org.preferred_payment_method || 'ACH'}
                          </span>
                        </div>
                        {org.stripe_customer_id && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#8A9AB0] text-xs shrink-0">Stripe</span>
                            <span className="text-[#8A9AB0] text-xs font-mono truncate">{org.stripe_customer_id}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2a3d55]">
                          <span className="text-[#4a5d75] text-xs shrink-0">Org ID</span>
                          <span className="text-[#4a5d75] text-xs font-mono truncate">{org.id}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Users */}
                <div className="bg-[#1a2d45] rounded-xl p-5">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Users ({members.length})</p>
                  <div className="space-y-2">
                    {members.map(u => {
                      const platform = u.last_login_platform
                      const platformBadge = platform === 'ios'
                        ? { label: 'iPhone', cls: 'bg-blue-500/20 text-blue-400' }
                        : platform === 'android'
                        ? { label: 'Android', cls: 'bg-green-500/20 text-green-400' }
                        : platform === 'web'
                        ? { label: 'Web', cls: 'bg-[#2a3d55] text-[#8A9AB0]' }
                        : null
                      const roleLabel = u.org_role || u.role || 'user'
                      const roleBadgeCls =
                        roleLabel === 'admin'       ? 'bg-[#C8622A]/20 text-[#C8622A] border border-[#C8622A]/30' :
                        roleLabel === 'technician'  ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30' :
                        roleLabel === 'rep'         ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' :
                        roleLabel === 'superadmin'  ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30' :
                        'bg-[#2a3d55] text-[#8A9AB0] border border-[#2a3d55]'
                      return (
                        <div key={u.id} className="flex items-center justify-between bg-[#0F1C2E] rounded-lg px-4 py-3 border border-[#2a3d55]">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-white text-sm font-medium">{u.full_name || '—'}</p>
                              <span className={`text-xs px-2 py-0.5 rounded font-semibold capitalize ${roleBadgeCls}`}>{roleLabel}</span>
                              {platformBadge && (
                                <span className={`text-xs px-2 py-0.5 rounded font-semibold ${platformBadge.cls}`}>
                                  {platformBadge.label}
                                </span>
                              )}
                            </div>
                            <a href={`mailto:${u.email}`} className="text-[#C8622A] text-xs hover:underline">{u.email}</a>
                            {u.phone && <p className="text-[#8A9AB0] text-xs">{u.phone}</p>}
                            <p className="text-[#4a5d75] text-xs mt-0.5">
                              {u.last_login
                                ? <>Last login <span className="text-[#8A9AB0]">{new Date(u.last_login).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span></>
                                : 'Never logged in'
                              }
                            </p>
                          </div>
                          <button
                            onClick={async () => {
                              if (!confirm(`Delete user ${u.email}? This cannot be undone.`)) return
                              const { data, error } = await supabase.functions.invoke('delete-org-users', { body: { userId: u.id } })
                              if (error) { alert('Failed to delete user: ' + await fnErrorText(error)); return }
                              if (data?.note) alert(data.note)
                              fetchOrgDetail(org.id)
                            }}
                            className="text-red-500/50 hover:text-red-400 text-xs transition-colors px-2 py-1 shrink-0"
                          >
                            Delete
                          </button>
                        </div>
                      )
                    })}
                    {members.length === 0 && <p className="text-[#8A9AB0] text-sm">No users yet.</p>}
                  </div>
                </div>

                </>}

                {/* ── Billing Tab ── */}
                {orgDetailTab === 'billing' && <>

                {/* AI Usage — top of billing tab */}
                {(() => {
                  const aiCount = orgDetail[org.id]?.aiUsageThisMonth ?? aiUsageSummary.byOrg.find(r => r.org_id === org.id)?.request_count ?? null
                  const limit = org.ai_request_limit ?? 1000
                  const pct = aiCount !== null ? Math.min(100, (aiCount / limit) * 100) : 0
                  return (
                    <div className="bg-[#1a2d45] rounded-xl p-4">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">AI Requests This Month</p>
                        <p className="text-white text-sm font-bold font-mono">{aiCount ?? '—'} / {limit}</p>
                      </div>
                      <div className="w-full bg-[#0F1C2E] rounded-full h-2 mb-3">
                        <div className="h-2 rounded-full transition-all" style={{
                          width: `${Math.max(aiCount > 0 ? 2 : 0, pct)}%`,
                          backgroundColor: pct > 80 ? '#ef4444' : '#C8622A',
                        }} />
                      </div>
                      {aiCount === 0 && <p className="text-[#4a5d75] text-xs mb-2">No usage this month</p>}
                      <div className="flex items-center gap-2">
                        <span className="text-[#8A9AB0] text-xs">Monthly limit:</span>
                        <input type="number" defaultValue={limit}
                          onBlur={async e => {
                            const val = parseInt(e.target.value)
                            if (!val || val < 1) return
                            await supabase.from('organizations').update({ ai_request_limit: val }).eq('id', org.id)
                            setOrgs(prev => prev.map(o => o.id === org.id ? { ...o, ai_request_limit: val } : o))
                          }}
                          className="w-24 bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-0.5 text-xs focus:outline-none focus:border-[#C8622A]"
                        />
                        <span className="text-[#8A9AB0] text-xs">requests/mo</span>
                      </div>
                    </div>
                  )
                })()}

                {/* Subscription */}
                <div className="bg-[#1a2d45] rounded-xl p-5 space-y-4">
                  {org.stripe_customer_id ? (
                    <>
                      {/* ── Stripe mode ── */}
                      <div className="flex items-center justify-between">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Subscription</p>
                        <div className="flex gap-2">
                          <button onClick={() => { setStripeDataError(null); fetchStripeData(org.id) }} disabled={stripeDataLoading}
                            className="bg-[#2a3d55] text-[#8A9AB0] hover:text-white px-3 py-1 rounded text-xs transition-colors disabled:opacity-50">
                            {stripeDataLoading ? '↻ Syncing…' : '↻ Sync'}
                          </button>
                          <button onClick={() => openStripeModal(org)} className="bg-[#C8622A]/20 text-[#C8622A] px-3 py-1 rounded text-xs font-semibold hover:bg-[#C8622A]/30 transition-colors">
                            Change Plan
                          </button>
                          <button onClick={async () => {
                            if (!confirm('Disconnect this org from Stripe? This only removes the link in ForgePt — it does not delete anything in Stripe.')) return
                            await supabase.from('organizations').update({ stripe_customer_id: null, billing_status: 'trial' }).eq('id', org.id)
                            setStripeData(null); setStripeDataError(null); fetchData()
                          }} className="bg-[#2a3d55] text-[#8A9AB0] hover:text-red-400 px-3 py-1 rounded text-xs transition-colors">
                            Disconnect
                          </button>
                        </div>
                      </div>

                      {stripeDataLoading && (
                        <p className="text-[#8A9AB0] text-xs animate-pulse">Fetching Stripe data…</p>
                      )}

                      {stripeDataError && !stripeDataLoading && (
                        <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 flex items-center justify-between">
                          <p className="text-red-400 text-xs">{stripeDataError}</p>
                          <button onClick={() => fetchStripeData(org.id)} className="text-[#8A9AB0] hover:text-white text-xs ml-3 flex-shrink-0">Retry</button>
                        </div>
                      )}

                      {!stripeData && !stripeDataLoading && !stripeDataError && (
                        <p className="text-[#8A9AB0] text-xs">Click Sync to load live data from Stripe.</p>
                      )}

                      {stripeData?.connected && stripeData?.subscription && (
                        <>
                          {/* Incomplete banner */}
                          {stripeData.subscription.status === 'incomplete' && (
                            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4 flex gap-3">
                              <div className="text-yellow-400 text-base mt-0.5 flex-shrink-0">⚠</div>
                              <div className="flex-1 min-w-0">
                                <p className="text-yellow-400 text-xs font-semibold mb-1">Awaiting First Payment</p>
                                <p className="text-[#8A9AB0] text-xs mb-3">The subscription was created but the first invoice hasn't been paid yet. Send this payment link to the org admin — once they pay, the subscription activates automatically.</p>
                                {stripeData.invoiceUrl && (
                                  <button
                                    onClick={() => { navigator.clipboard.writeText(stripeData.invoiceUrl); setBillingSaved('copied_' + org.id); setTimeout(() => setBillingSaved(null), 2500) }}
                                    className="bg-yellow-500/20 text-yellow-400 px-4 py-2 rounded text-xs font-semibold hover:bg-yellow-500/30 transition-colors">
                                    {billingSaved === 'copied_' + org.id ? '✓ Copied!' : 'Copy Payment Link'}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Past due banner */}
                          {stripeData.subscription.status === 'past_due' && (
                            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                              <p className="text-red-400 text-xs font-semibold mb-1">Payment Past Due</p>
                              <p className="text-[#8A9AB0] text-xs">The last charge failed. The org needs to update their payment method via Stripe Dashboard.</p>
                            </div>
                          )}

                          {/* Details grid */}
                          <div className="grid grid-cols-2 gap-3">
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">Plan</p>
                              <p className="text-white text-sm font-semibold">{stripeData.subscription.plan_name || org.plan || '—'}</p>
                            </div>
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">Status</p>
                              <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                                stripeData.subscription.status === 'active'     ? 'bg-green-500/20 text-green-400' :
                                stripeData.subscription.status === 'past_due'   ? 'bg-red-500/20 text-red-400' :
                                stripeData.subscription.status === 'incomplete' ? 'bg-yellow-500/20 text-yellow-400' :
                                'bg-[#2a3d55] text-[#8A9AB0]'
                              }`}>{stripeData.subscription.status}</span>
                            </div>
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">Amount</p>
                              <p className="text-white text-sm font-semibold">
                                ${((stripeData.subscription.amount || 0) / 100).toLocaleString()}/{stripeData.subscription.interval === 'year' ? 'yr' : 'mo'}
                              </p>
                            </div>
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">Next Billing</p>
                              {stripeData.subscription.current_period_end ? (
                                <p className="text-white text-sm">
                                  {new Date(stripeData.subscription.current_period_end * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                </p>
                              ) : (
                                <p className="text-[#8A9AB0] text-xs">Pending first payment</p>
                              )}
                              {stripeData.subscription.due_date && (
                                <p className="text-yellow-400 text-xs mt-1">
                                  Invoice due {new Date(stripeData.subscription.due_date * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                            <p className="text-[#8A9AB0] text-xs mb-1">Payment Method</p>
                            <div className="flex items-center justify-between">
                              <span className={`text-xs font-semibold px-2 py-0.5 rounded ${org.preferred_payment_method === 'Credit Card' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-blue-500/20 text-blue-400'}`}>
                                {org.preferred_payment_method || 'ACH'}
                              </span>
                              <button onClick={() => openStripeModal(org)} className="text-[#8A9AB0] hover:text-white text-xs transition-colors">Change</button>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">Customer Since</p>
                              <p className="text-white text-xs font-semibold">
                                {org.created_at ? new Date(org.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '—'}
                              </p>
                            </div>
                            <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                              <p className="text-[#8A9AB0] text-xs mb-1">QBO Add-on</p>
                              {org.quickbooks_addon
                                ? <span className="text-[#2CA01C] text-xs font-semibold">✓ Active (+$25/mo)</span>
                                : <span className="text-[#8A9AB0] text-xs">Not included</span>}
                            </div>
                          </div>
                          {/* Update Amount inline form */}
                          <div className="border-t border-[#2a3d55] pt-3">
                            {!updateAmountOpen ? (
                              <button onClick={() => { setUpdateAmountOpen(true); setUpdateAmountResult(null); setUpdateAmountForm({ amount: '', interval: stripeData.subscription.interval || 'year', planName: stripeData.subscription.plan_name || '', proration: 'none' }) }}
                                className="text-[#8A9AB0] hover:text-white text-xs transition-colors">
                                + Update Amount
                              </button>
                            ) : (
                              <div className="space-y-3">
                                <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Update Amount</p>
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="text-[#8A9AB0] text-xs mb-1 block">New Total ($)</label>
                                    <input
                                      type="number" min="1" step="1"
                                      placeholder={`${((stripeData.subscription.amount || 0) / 100).toLocaleString()}`}
                                      value={updateAmountForm.amount}
                                      onChange={e => setUpdateAmountForm(p => ({ ...p, amount: e.target.value }))}
                                      className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-1.5 text-sm focus:outline-none focus:border-[#C8622A]"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[#8A9AB0] text-xs mb-1 block">Interval</label>
                                    <select value={updateAmountForm.interval} onChange={e => setUpdateAmountForm(p => ({ ...p, interval: e.target.value }))}
                                      className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-1.5 text-sm focus:outline-none focus:border-[#C8622A]">
                                      <option value="year">Annual</option>
                                      <option value="month">Monthly</option>
                                    </select>
                                  </div>
                                </div>
                                <div>
                                  <label className="text-[#8A9AB0] text-xs mb-1 block">Plan Label (optional)</label>
                                  <input type="text" placeholder={stripeData.subscription.plan_name || 'e.g. Full Platform'}
                                    value={updateAmountForm.planName}
                                    onChange={e => setUpdateAmountForm(p => ({ ...p, planName: e.target.value }))}
                                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-1.5 text-sm focus:outline-none focus:border-[#C8622A]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[#8A9AB0] text-xs mb-1 block">When to apply</label>
                                  <div className="flex gap-2">
                                    {[{ v: 'none', label: 'Next renewal' }, { v: 'create_prorations', label: 'Prorate now' }].map(opt => (
                                      <button key={opt.v} type="button"
                                        onClick={() => setUpdateAmountForm(p => ({ ...p, proration: opt.v }))}
                                        className={`flex-1 py-1.5 rounded text-xs font-medium border transition-colors ${updateAmountForm.proration === opt.v ? 'border-[#C8622A] bg-[#C8622A]/10 text-[#C8622A]' : 'border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A]'}`}>
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                {updateAmountResult && (
                                  <p className={`text-xs ${updateAmountResult.success ? 'text-green-400' : 'text-red-400'}`}>{updateAmountResult.message}</p>
                                )}
                                <div className="flex gap-2">
                                  <button onClick={() => { setUpdateAmountOpen(false); setUpdateAmountResult(null) }} className="flex-1 py-1.5 text-[#8A9AB0] hover:text-white text-xs transition-colors">Cancel</button>
                                  <button onClick={() => updateSubscriptionAmount(org.id)} disabled={updatingAmount || !updateAmountForm.amount}
                                    className="flex-1 bg-[#C8622A] text-white py-1.5 rounded text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                                    {updatingAmount ? 'Updating...' : 'Apply'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <a href={`https://dashboard.stripe.com/customers/${stripeData.customerId}`} target="_blank" rel="noreferrer" className="text-[#8A9AB0] text-xs font-mono hover:text-[#C8622A] transition-colors" title="Open in Stripe">{stripeData.customerId}</a>
                            <a href={`https://dashboard.stripe.com/subscriptions/${stripeData.subscription.id}`} target="_blank" rel="noreferrer" className="text-[#8A9AB0] text-xs font-mono hover:text-[#C8622A] transition-colors" title="Open in Stripe">{stripeData.subscription.id}</a>
                          </div>
                        </>
                      )}

                      {stripeData?.connected && !stripeData?.subscription && (
                        <div className="bg-[#0F1C2E] rounded-lg p-4 border border-[#2a3d55] text-center space-y-2">
                          <p className="text-[#8A9AB0] text-xs">Customer exists in Stripe but no subscription found.</p>
                          <button onClick={() => openStripeModal(org)} className="bg-[#C8622A] text-white px-4 py-2 rounded text-xs font-semibold hover:bg-[#b5571f] transition-colors">Create Subscription</button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {/* ── Trial / Manual mode ── */}
                      <div className="flex items-center justify-between">
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Billing</p>
                        <button onClick={() => openStripeModal(org)} className="bg-[#C8622A] text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-[#b5571f] transition-colors">
                          + Set Up Stripe
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Plan</p>
                          <p className="text-white text-sm font-semibold">{org.plan || 'Trial'}</p>
                        </div>
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Status</p>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${getBillingStatusColor(org.billing_status || 'trial')}`}>{org.billing_status || 'trial'}</span>
                        </div>
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Rate</p>
                          <p className="text-white text-sm font-semibold">${org.monthly_rate || 0}/mo</p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Payment Method</p>
                          <div className="flex items-center justify-between">
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded ${org.preferred_payment_method === 'Credit Card' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-blue-500/20 text-blue-400'}`}>
                              {org.preferred_payment_method || 'ACH'}
                            </span>
                            <button onClick={() => startEditingBilling(org)} className="text-[#8A9AB0] hover:text-white text-xs transition-colors">Change</button>
                          </div>
                        </div>
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Customer Since</p>
                          <p className="text-white text-xs font-semibold">
                            {org.created_at ? new Date(org.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '—'}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">QBO Add-on</p>
                          {org.quickbooks_addon
                            ? <span className="text-[#2CA01C] text-xs font-semibold">✓ Active</span>
                            : <span className="text-[#8A9AB0] text-xs">Not included</span>}
                        </div>
                        <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs mb-1">Trial Ends</p>
                          {org.trial_ends_at ? (
                            <p className={`text-xs font-semibold ${Math.ceil((new Date(org.trial_ends_at) - new Date()) / 86400000) <= 7 ? 'text-red-400' : 'text-yellow-400'}`}>
                              {new Date(org.trial_ends_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                              {' '}({Math.ceil((new Date(org.trial_ends_at) - new Date()) / 86400000)}d)
                            </p>
                          ) : <span className="text-[#8A9AB0] text-xs">Not set</span>}
                        </div>
                      </div>


                      <div className="pt-1 border-t border-[#2a3d55]">
                        <button onClick={() => editingBilling === org.id ? setEditingBilling(null) : startEditingBilling(org)}
                          className="text-[#8A9AB0] hover:text-white text-xs transition-colors">
                          {editingBilling === org.id ? '↑ Close' : '✎ Edit billing manually'}
                        </button>
                      </div>

                      {editingBilling === org.id && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-[#8A9AB0] text-xs mb-1 block">Plan</label>
                              <select value={billingForm.plan} onChange={e => {
                                const suggested = planMonthlyRate(e.target.value)
                                setBillingForm(p => ({ ...p, plan: e.target.value, ...(suggested != null ? { monthly_rate: suggested } : {}) }))
                              }} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                                {PLANS.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-[#8A9AB0] text-xs mb-1 block">Status</label>
                              <select value={billingForm.billing_status} onChange={e => setBillingForm(p => ({ ...p, billing_status: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                                {['trial', 'pending', 'active', 'past_due', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-[#8A9AB0] text-xs mb-1 block">Monthly Rate ($)</label>
                              <input type="number" value={billingForm.monthly_rate} onChange={e => setBillingForm(p => ({ ...p, monthly_rate: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                            </div>
                            <div>
                              <label className="text-[#8A9AB0] text-xs mb-1 block">Trial Ends</label>
                              <input type="date" value={billingForm.trial_ends_at} onChange={e => setBillingForm(p => ({ ...p, trial_ends_at: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                            </div>
                            <div>
                              <label className="text-[#8A9AB0] text-xs mb-1 block">Payment Method</label>
                              <select value={billingForm.preferred_payment_method || 'ACH'} onChange={e => setBillingForm(p => ({ ...p, preferred_payment_method: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                                <option value="ACH">ACH / Bank Transfer</option>
                                <option value="Credit Card">Credit Card (+3% fee)</option>
                              </select>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <button onClick={() => updateBilling(org.id)} className="bg-[#C8622A] text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">Save Changes</button>
                            {billingSaved === org.id && <span className="text-green-400 text-xs">✓ Saved</span>}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                </>}

                {/* ── Settings Tab ── */}
                {orgDetailTab === 'settings' && <>

                {/* Feature Flags */}
                <div className="bg-[#1a2d45] rounded-xl p-5 space-y-4">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Features</p>
                  {Object.entries(
                    [
                      { key: 'feature_proposals', label: 'Proposals', group: 'Core' },
                      { key: 'feature_crm', label: 'CRM', group: 'Core' },
                      { key: 'feature_send_proposal', label: 'Send Proposal', group: 'Core' },
                      { key: 'feature_purchase_orders', label: 'Purchase Orders', group: 'Core' },
                      { key: 'feature_invoices', label: 'Invoices', group: 'Core' },
                      { key: 'feature_site_photos', label: 'Site Photos', group: 'Core' },
                      { key: 'feature_ai_email', label: 'AI Email', group: 'AI Tools' },
                      { key: 'feature_ai_bom', label: 'AI BOM', group: 'AI Tools' },
                      { key: 'feature_ai_agent', label: 'AI Agent', group: 'AI Tools' },
                      { key: 'feature_drawing_reader', label: 'Drawing Reader', group: 'AI Tools' },
                      { key: 'feature_spec_reader', label: 'Spec Reader', group: 'AI Tools' },
                      { key: 'feature_drawing_tool', label: 'Designer', group: 'Designer' },
                      { key: 'feature_designer_only', label: 'Designer Only Mode', group: 'Designer' },
                      { key: 'feature_api', label: 'API Access', group: 'Other' },
                      { key: 'feature_embed', label: 'Embedded Designer', group: 'Other', sub: true, requires: 'feature_api' },
                      { key: 'feature_regions', label: 'Regions', group: 'Other' },
                      { key: 'feature_compliance_fields', label: 'Compliance Fields', group: 'Other' },
                      { key: 'feature_inventory', label: 'Inventory Management', group: 'Other' },
                    ].reduce((acc, f) => { (acc[f.group] = acc[f.group] || []).push(f); return acc }, {})
                  ).map(([group, flags]) => (
                    <div key={group}>
                      <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">{group}</p>
                      <div className="divide-y divide-[#2a3d55] border border-[#2a3d55] rounded-lg overflow-hidden">
                        {flags.map(flag => {
                          const locked = flag.requires && !org[flag.requires]
                          const enabled = !!org[flag.key]
                          return (
                            <div key={flag.key} className={`flex items-center justify-between py-2.5 bg-[#0F1C2E] ${flag.sub ? 'pl-7 pr-3 border-l-2 border-[#C8622A]/20' : 'px-3'}`}>
                              <span className={`text-sm ${locked ? 'text-[#4a5d75]' : 'text-white'}`}>{flag.label}</span>
                              <button disabled={locked}
                                onClick={() => toggleFeatureFlag(org.id, flag.key, enabled)}
                                className={`relative inline-flex items-center w-11 h-6 rounded-full transition-colors duration-200 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed ${enabled ? 'bg-[#C8622A]' : 'bg-[#4B5563]'}`}>
                                <span className={`inline-block w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Org Type + Designer/Catalog */}
                <div className="bg-[#1a2d45] rounded-xl p-5 space-y-4">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Advanced Settings</p>
                    <div>
                      <label className="text-[#8A9AB0] text-xs mb-1 block font-semibold uppercase tracking-wide">Organization Name</label>
                      <input
                        type="text"
                        value={orgForm.name || ''}
                        onChange={e => setOrgForm(p => ({ ...p, name: e.target.value }))}
                        className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]"
                      />
                    </div>
                    <div>
                      <label className="text-[#8A9AB0] text-xs mb-2 block font-semibold uppercase tracking-wide">Org Type</label>
                      <div className="grid grid-cols-3 gap-2">
                        {ORG_TYPES.map(type => (
                          <button key={type.value} onClick={() => setOrgForm(p => ({ ...p, org_type: type.value }))}
                            className={`p-3 rounded-lg border text-left transition-colors ${orgForm.org_type === type.value ? 'border-[#C8622A] bg-[#C8622A]/10' : 'border-[#2a3d55] bg-[#0F1C2E] hover:border-[#3a4d65]'}`}>
                            <p className={`text-sm font-semibold ${orgForm.org_type === type.value ? 'text-[#C8622A]' : 'text-white'}`}>{type.label}</p>
                            <p className="text-[#8A9AB0] text-xs mt-0.5">{type.desc}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                    {orgForm.feature_drawing_tool && (
                      <div>
                        <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Designer — Allowed Manufacturers</p>
                        <DesignerMfrPicker selected={orgForm.designer_allowed_manufacturers || []} onChange={v => setOrgForm(p => ({ ...p, designer_allowed_manufacturers: v }))} />
                      </div>
                    )}
                    {orgForm.feature_drawing_tool && (
                      <div>
                        <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Designer — Enabled Industries</p>
                        <DesignerIndustryPicker selected={orgForm.designer_enabled_industries || []} onChange={v => setOrgForm(p => ({ ...p, designer_enabled_industries: v }))} />
                      </div>
                    )}
                    <CatalogAccessPicker selected={orgForm.enabled_catalogs || []} onChange={v => setOrgForm(p => ({ ...p, enabled_catalogs: v }))} />
                    <div className="flex justify-end pt-2">
                      <button onClick={() => saveOrgSettings(org.id)} className="bg-[#C8622A] text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">Save Settings</button>
                    </div>
                </div>

                {/* Notes */}
                <div className="bg-[#1a2d45] rounded-xl p-5">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Notes</p>
                  <textarea
                    value={orgNotes[org.id] || ''}
                    onChange={e => setOrgNotes(prev => ({ ...prev, [org.id]: e.target.value }))}
                    placeholder="Add private notes about this org..."
                    rows={3}
                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A] resize-none placeholder-[#4a5d75]"
                  />
                  <div className="flex items-center justify-end gap-3 mt-2">
                    {noteSaved === org.id && <span className="text-green-400 text-xs font-semibold">Saved!</span>}
                    <button onClick={() => saveOrgNote(org.id)} disabled={savingNote === org.id} className="bg-[#C8622A] text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">{savingNote === org.id ? 'Saving...' : 'Save Note'}</button>
                  </div>
                </div>

                </>}
              </div>
            )
          })() : (
          /* ── Org Card Grid ── */
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <h3 className="text-white font-bold text-lg">Organizations</h3>
                <span className="bg-[#2a3d55] text-[#8A9AB0] text-xs font-semibold px-2 py-0.5 rounded-full">{orgs.length}</span>
              </div>
              <input
                type="text"
                value={orgSearch}
                onChange={e => setOrgSearch(e.target.value)}
                placeholder="Search name or email..."
                className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-1.5 text-sm w-64 focus:outline-none focus:border-[#C8622A] placeholder-[#4a5d75]"
              />
            </div>
            {loading ? <p className="text-[#8A9AB0]">Loading...</p> : orgs.length === 0 ? <p className="text-[#8A9AB0]">No organizations yet.</p> : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {orgs.filter(o => {
                  if (!orgSearch) return true
                  const q = orgSearch.toLowerCase()
                  const adm = getOrgAdmin(o.id)
                  return o.name?.toLowerCase().includes(q) || adm?.email?.toLowerCase().includes(q)
                }).map(org => {
                  const admin = getOrgAdmin(org.id)
                  const memberCount = getOrgProfiles(org.id).length
                  const status = org.status || 'active'
                  const health = getOrgHealth(org.id)
                  const stats = getOrgStats(org.id)

                  return (
                    <div key={org.id} onClick={() => { setSelectedOrg(org.id); setEditingOrg(null); setOrgDetailTab('overview'); startEditingOrg(org); fetchOrgDetail(org.id); setStripeData(null); setStripeDataError(null); fetchStripeData(org.id) }}
                      className="bg-[#0F1C2E] border border-[#2a3d55] rounded-xl p-4 cursor-pointer hover:border-[#C8622A]/40 transition-all">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <div className={`w-2 h-2 rounded-full flex-shrink-0 ${health.dot}`} />
                        <p className="text-white font-semibold text-sm">{org.name}</p>
                        <span className={`text-xs px-1.5 py-0.5 rounded ${getOrgTypeColor(org.org_type || 'integrator')}`}>{org.org_type || 'integrator'}</span>
                        <span className={`text-xs px-1.5 py-0.5 rounded ${status === 'pending' ? 'bg-yellow-500/20 text-yellow-400' : status === 'suspended' ? 'bg-red-500/20 text-red-400' : 'bg-green-500/20 text-green-400'}`}>{status}</span>
                      </div>
                      <p className="text-[#8A9AB0] text-xs mb-2">{admin?.email || '—'} · {memberCount} user{memberCount !== 1 ? 's' : ''}</p>
                      <div className="flex gap-1 mb-3 flex-wrap">
                        {org.feature_crm && <span className="text-xs px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-400">CRM</span>}
                        {org.feature_drawing_tool && <span className="text-xs px-1.5 py-0.5 rounded bg-[#C8622A]/15 text-[#C8622A]">Designer</span>}
                        {org.feature_ai_bom && <span className="text-xs px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-400">AI BOM</span>}
                        {org.feature_inventory && <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400">Inventory</span>}
                      </div>
                      <div className="flex gap-4 pt-3 border-t border-[#2a3d55]">
                        <div><p className="text-[#4a5d75] text-xs">Props</p><p className="text-white text-sm font-bold">{stats.total}</p></div>
                        <div><p className="text-[#4a5d75] text-xs">Won</p><p className="text-green-400 text-sm font-bold">{stats.won}</p></div>
                        <div><p className="text-[#4a5d75] text-xs">Clients</p><p className="text-white text-sm font-bold">{stats.clients}</p></div>
                        {stats.last30 > 0 && <div><p className="text-[#4a5d75] text-xs">30d</p><p className="text-[#C8622A] text-sm font-bold">{stats.last30}</p></div>}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          )}
          </div>
        )}

        {/* Billing Tab */}
        {activeTab === 'billing' && (() => {
          const cancelledOrgs = orgs.filter(o => o.billing_status === 'cancelled').length
          const planMap = new Map()
          orgs.forEach(org => {
            const plan = org.plan || 'Trial'
            if (!planMap.has(plan)) planMap.set(plan, { count: 0, revenue: 0, active: 0 })
            const entry = planMap.get(plan)
            entry.count++
            if (org.billing_status === 'active') { entry.active++; entry.revenue += parseFloat(org.monthly_rate) || 0 }
          })
          const planBreakdown = [...planMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue)

          const achActive = orgs.filter(o => o.billing_status === 'active' && (o.preferred_payment_method || 'ACH') === 'ACH')
          const ccActive  = orgs.filter(o => o.billing_status === 'active' && o.preferred_payment_method === 'Credit Card')
          const achMRR    = achActive.reduce((s, o) => s + (parseFloat(o.monthly_rate) || 0), 0)
          const ccMRR     = ccActive.reduce((s, o) => s + (parseFloat(o.monthly_rate) || 0), 0)

          const pastDueList = orgs.filter(o => o.billing_status === 'past_due').sort((a, b) => (a.monthly_rate || 0) < (b.monthly_rate || 0) ? 1 : -1)
          const trialsExpiring = orgs
            .filter(o => o.billing_status === 'trial' && o.trial_ends_at)
            .map(o => ({ ...o, daysLeft: Math.ceil((new Date(o.trial_ends_at) - new Date()) / 86400000) }))
            .filter(o => o.daysLeft <= 30)
            .sort((a, b) => a.daysLeft - b.daysLeft)

          const activeTable = orgs
            .filter(o => o.billing_status === 'active')
            .sort((a, b) => (b.monthly_rate || 0) - (a.monthly_rate || 0))

          const customerSince = (createdAt) => {
            const months = Math.floor((Date.now() - new Date(createdAt)) / (30 * 24 * 60 * 60 * 1000))
            return months < 1 ? 'New' : months === 1 ? '1 mo' : `${months} mo`
          }

          return (
            <div className="space-y-5">
              {/* Revenue summary */}
              <div className="grid grid-cols-7 gap-4">
                {[
                  { label: 'MRR',         value: `$${mrr.toLocaleString()}`,         color: 'text-[#C8622A]' },
                  { label: 'ARR',         value: `$${arr.toLocaleString()}`,         color: 'text-[#C8622A]' },
                  { label: 'Active',      value: activeOrgs,                          color: 'text-green-400' },
                  { label: 'Pending',     value: pendingOrgs,                         color: pendingOrgs > 0 ? 'text-blue-400' : 'text-[#8A9AB0]' },
                  { label: 'Past Due',    value: pastDueOrgs,                         color: pastDueOrgs > 0 ? 'text-red-400' : 'text-[#8A9AB0]' },
                  { label: 'Trials',      value: trialOrgs,                           color: 'text-yellow-400' },
                  { label: 'Cancelled',   value: cancelledOrgs,                       color: 'text-[#8A9AB0]' },
                ].map(s => (
                  <div key={s.label} className="bg-[#1a2d45] rounded-xl p-4">
                    <p className="text-[#8A9AB0] text-xs mb-1">{s.label}</p>
                    <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>

              {/* Plan breakdown + Payment method split */}
              <div className="grid grid-cols-2 gap-5">
                <div className="bg-[#1a2d45] rounded-xl p-5">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Revenue by Plan</p>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#2a3d55]">
                        {['Plan', 'Active', 'MRR'].map(h => <th key={h} className="text-[#8A9AB0] text-left py-1.5 pr-3 font-normal text-xs">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {planBreakdown.map(([plan, data]) => (
                        <tr key={plan} className="border-b border-[#2a3d55]/50">
                          <td className="py-2 pr-3 text-white text-xs font-medium">{plan}</td>
                          <td className="py-2 pr-3 text-[#8A9AB0] text-xs">{data.active}/{data.count}</td>
                          <td className="py-2 text-[#C8622A] text-xs font-semibold font-mono">{data.revenue > 0 ? `$${data.revenue.toLocaleString()}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-[#1a2d45] rounded-xl p-5 space-y-4">
                  <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Payment Method Split</p>
                  <div className="space-y-3">
                    <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-blue-400 text-xs font-semibold">ACH / Bank Transfer</span>
                        <span className="text-white text-xs font-mono font-semibold">${achMRR.toLocaleString()}/mo</span>
                      </div>
                      <p className="text-[#8A9AB0] text-xs">{achActive.length} active org{achActive.length !== 1 ? 's' : ''} · no surcharge</p>
                    </div>
                    <div className="bg-[#0F1C2E] rounded-lg p-3 border border-[#2a3d55]">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-yellow-400 text-xs font-semibold">Credit Card</span>
                        <span className="text-white text-xs font-mono font-semibold">${ccMRR.toLocaleString()}/mo</span>
                      </div>
                      <p className="text-[#8A9AB0] text-xs">{ccActive.length} active org{ccActive.length !== 1 ? 's' : ''} · +3% surcharge on invoices</p>
                    </div>
                    {ccMRR > 0 && (
                      <div className="text-[#8A9AB0] text-xs pt-1 border-t border-[#2a3d55]">
                        Est. surcharge collected: <span className="text-[#C8622A] font-semibold">${Math.round(ccMRR * 0.03).toLocaleString()}/mo</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action items */}
              {(pastDueList.length > 0 || trialsExpiring.length > 0) && (
                <div className="grid grid-cols-2 gap-5">
                  {pastDueList.length > 0 && (
                    <div className="bg-[#1a2d45] rounded-xl p-5">
                      <p className="text-red-400 text-xs font-semibold uppercase tracking-wide mb-3">Past Due — Needs Attention</p>
                      <div className="space-y-2">
                        {pastDueList.map(org => (
                          <div key={org.id} className="flex items-center justify-between bg-red-500/5 border border-red-500/20 rounded-lg px-3 py-2.5">
                            <div>
                              <p className="text-white text-sm font-medium">{org.name}</p>
                              <p className="text-[#8A9AB0] text-xs">{org.plan} · ${org.monthly_rate || 0}/mo</p>
                            </div>
                            <button onClick={() => { setActiveTab('orgs'); setSelectedOrg(org.id); setOrgDetailTab('overview'); setEditingOrg(null); startEditingOrg(org); fetchOrgDetail(org.id); setStripeData(null); setStripeDataError(null); fetchStripeData(org.id) }}
                              className="text-[#C8622A] text-xs hover:text-white transition-colors">View →</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {trialsExpiring.length > 0 && (
                    <div className="bg-[#1a2d45] rounded-xl p-5">
                      <p className="text-yellow-400 text-xs font-semibold uppercase tracking-wide mb-3">Trials Expiring Soon</p>
                      <div className="space-y-2">
                        {trialsExpiring.map(org => (
                          <div key={org.id} className="flex items-center justify-between bg-yellow-500/5 border border-yellow-500/20 rounded-lg px-3 py-2.5">
                            <div>
                              <p className="text-white text-sm font-medium">{org.name}</p>
                              <p className="text-[#8A9AB0] text-xs">{org.plan}</p>
                            </div>
                            <div className="text-right">
                              <p className={`text-xs font-semibold ${org.daysLeft <= 7 ? 'text-red-400' : 'text-yellow-400'}`}>
                                {org.daysLeft <= 0 ? 'Expired' : `${org.daysLeft}d left`}
                              </p>
                              <button onClick={() => { setActiveTab('orgs'); setSelectedOrg(org.id); setOrgDetailTab('overview'); setEditingOrg(null); startEditingOrg(org); fetchOrgDetail(org.id); setStripeData(null); setStripeDataError(null); fetchStripeData(org.id) }}
                                className="text-[#8A9AB0] text-xs hover:text-white transition-colors">View →</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Active accounts table */}
              <div className="bg-[#1a2d45] rounded-xl p-5">
                <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Active Accounts — Sorted by Revenue</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#2a3d55]">
                        {['Org', 'Plan', 'Rate/mo', 'Payment', 'QBO', 'Tenure', 'Stripe'].map(h => (
                          <th key={h} className="text-[#8A9AB0] text-left py-2 pr-4 font-normal text-xs whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeTable.map(org => (
                        <tr key={org.id} className="border-b border-[#2a3d55]/50 hover:bg-[#2a3d55]/20 cursor-pointer transition-colors"
                          onClick={() => { setActiveTab('orgs'); setSelectedOrg(org.id); setOrgDetailTab('overview'); setEditingOrg(null); startEditingOrg(org); fetchOrgDetail(org.id); setStripeData(null); setStripeDataError(null); fetchStripeData(org.id) }}>
                          <td className="py-2.5 pr-4">
                            <p className="text-white text-xs font-medium">{org.name}</p>
                          </td>
                          <td className="py-2.5 pr-4 text-[#8A9AB0] text-xs whitespace-nowrap">{org.plan}</td>
                          <td className="py-2.5 pr-4 text-[#C8622A] text-xs font-semibold font-mono">${(org.monthly_rate || 0).toLocaleString()}</td>
                          <td className="py-2.5 pr-4">
                            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${org.preferred_payment_method === 'Credit Card' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-blue-500/20 text-blue-400'}`}>
                              {org.preferred_payment_method === 'Credit Card' ? 'CC' : 'ACH'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4">
                            {org.quickbooks_addon
                              ? <span className="text-[#2CA01C] text-xs font-semibold">✓</span>
                              : <span className="text-[#8A9AB0] text-xs">—</span>}
                          </td>
                          <td className="py-2.5 pr-4 text-[#8A9AB0] text-xs">{org.created_at ? customerSince(org.created_at) : '—'}</td>
                          <td className="py-2.5 pr-4">
                            {org.stripe_subscription_id
                              ? <span className="text-green-400 text-xs">✓</span>
                              : <span className="text-[#8A9AB0] text-xs">—</span>}
                          </td>
                        </tr>
                      ))}
                      {activeTable.length === 0 && (
                        <tr><td colSpan={7} className="py-6 text-[#8A9AB0] text-xs text-center">No active accounts yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Metrics Tab */}
        {activeTab === 'platform' && (
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-white font-bold text-lg">Org Metrics</h3>
              <div className="flex items-center gap-2">
                <span className="text-[#8A9AB0] text-xs">Sort by:</span>
                {[
                  { key: 'health', label: 'Health' },
                  { key: 'proposals', label: 'Proposals' },
                  { key: 'last30', label: 'Last 30d' },
                  { key: 'clients', label: 'Clients' },
                  { key: 'wonValue', label: 'Won Value' },
                  { key: 'users', label: 'Users' },
                  { key: 'name', label: 'Name' },
                ].map(s => (
                  <button key={s.key} onClick={() => setMetricsSortBy(s.key)}
                    className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${metricsSortBy === s.key ? 'bg-[#C8622A] text-white' : 'bg-[#0F1C2E] text-[#8A9AB0] border border-[#2a3d55] hover:text-white'}`}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            {loading ? <p className="text-[#8A9AB0]">Loading...</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#2a3d55]">
                      {['Org Name', 'Type', 'Plan', 'Health', 'Proposals', 'Last 30d', 'Clients', 'Won Value', 'Users', 'Trial End'].map(h => (
                        <th key={h} className="text-[#8A9AB0] text-left py-2 pr-4 font-normal text-xs whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {getSortedOrgsForMetrics().map(org => {
                      const health = getOrgHealth(org.id)
                      const stats = getOrgStats(org.id)
                      const plan = getPlanInfo(org.plan || 'Trial')
                      const trialDaysLeft = org.trial_ends_at ? Math.ceil((new Date(org.trial_ends_at) - new Date()) / (1000 * 60 * 60 * 24)) : null
                      const userCount = getOrgProfiles(org.id).length

                      return (
                        <tr key={org.id} className={`border-b transition-colors cursor-pointer ${metricsRowColor(health.status)}`} onClick={() => { setActiveTab('orgs'); setSelectedOrg(org.id); setOrgDetailTab('overview'); setEditingOrg(null); startEditingOrg(org); fetchOrgDetail(org.id); setStripeData(null); setStripeDataError(null); fetchStripeData(org.id) }}>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2">
                              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${health.dot}`} />
                              <span className="text-white font-medium">{org.name}</span>
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            <span className={`text-xs px-2 py-0.5 rounded font-semibold ${getOrgTypeColor(org.org_type || 'integrator')}`}>{org.org_type || 'integrator'}</span>
                          </td>
                          <td className="py-3 pr-4">
                            <span className={`text-xs px-2 py-0.5 rounded font-semibold ${plan.bg} ${plan.color}`}>{org.plan || 'Trial'}</span>
                          </td>
                          <td className="py-3 pr-4">
                            <span className={`text-xs ${health.labelColor}`}>{health.label}</span>
                          </td>
                          <td className="text-white py-3 pr-4 font-semibold">{stats.total}</td>
                          <td className="text-[#8A9AB0] py-3 pr-4">{stats.last30}</td>
                          <td className="text-[#8A9AB0] py-3 pr-4">{stats.clients}</td>
                          <td className="text-[#C8622A] py-3 pr-4 font-semibold">{stats.wonValue > 0 ? `$${stats.wonValue.toLocaleString()}` : '—'}</td>
                          <td className="text-[#8A9AB0] py-3 pr-4">{userCount}</td>
                          <td className="py-3 pr-4">
                            {org.billing_status === 'trial' && trialDaysLeft !== null ? (
                              <span className={`text-xs ${trialDaysLeft <= 3 ? 'text-red-400' : 'text-yellow-400'}`}>
                                {trialDaysLeft > 0 ? `${trialDaysLeft}d left` : 'Expired'}
                              </span>
                            ) : (
                              <span className="text-[#8A9AB0] text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {activeTab === 'admin' && <CatalogsTab />}

      {/* Global Products */}
        {activeTab === 'admin' && (
          <div className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-white font-bold text-lg">Global Product Library</h3>
                <p className="text-[#8A9AB0] text-sm mt-0.5">
                  Manufacturer products available to all organizations in the symbol picker
                </p>
              </div>
              <button onClick={() => setShowImport(true)}
                className="flex items-center gap-2 px-4 py-2 bg-[#C8622A] text-white text-sm font-semibold rounded-lg hover:bg-[#b5571f] transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                </svg>
                Import Products
              </button>
            </div>
            <AddProductForm onAdded={() => {}} />
            <GlobalProductStats onRefresh={() => {}} />
          </div>
        )}

      {/* Import modal */}
      {showImport && (
        <GlobalProductsImport
          onClose={() => setShowImport(false)}
          onImported={() => setShowImport(false)}
        />
      )}

      {/* Delete Org Modal */}
      {deleteModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-[#1a2d45] rounded-2xl p-6 w-full max-w-md">
            <div className="w-12 h-12 rounded-full bg-red-500/20 flex items-center justify-center mx-auto mb-4">
              <span className="text-red-400 text-xl">⚠</span>
            </div>
            <h3 className="text-white font-bold text-lg mb-1 text-center">Delete Organization</h3>
            <p className="text-[#8A9AB0] text-sm mb-2 text-center">This will permanently delete <span className="text-white font-semibold">{deleteModal.name}</span> and all associated data:</p>
            <div className="bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-3 mb-4 text-xs text-red-400 space-y-1">
              <p>• All proposals and BOM line items</p>
              <p>• All clients and contacts</p>
              <p>• All invoices and purchase orders</p>
              <p>• All activity, tasks, and emails</p>
              <p>• All user accounts for this org</p>
              <p className="text-white font-semibold mt-2">This cannot be undone.</p>
            </div>
            <div className="mb-4">
              <label className="text-[#8A9AB0] text-xs mb-1 block">Type <span className="text-white font-mono">{deleteModal.name}</span> to confirm</label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={e => setDeleteConfirmText(e.target.value)}
                onKeyDown={e => {
                  e.stopPropagation()
                  if (e.key === 'Enter' && deleteConfirmText === deleteModal.name && !deletingOrg) deleteOrg()
                }}
                placeholder={deleteModal.name}
                autoFocus
                className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-red-500" />
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => { setDeleteModal(null); setDeleteConfirmText('') }}
                className="flex-1 py-2 text-[#8A9AB0] hover:text-white text-sm transition-colors">Cancel</button>
              <button type="button" onClick={deleteOrg} disabled={deletingOrg || deleteConfirmText !== deleteModal.name}
                className="flex-1 bg-red-600 text-white py-2 rounded-lg text-sm font-semibold hover:bg-red-700 transition-colors disabled:opacity-50">
                {deletingOrg ? 'Deleting...' : 'Delete Everything'}
              </button>
            </div>
          </div>
        </div>
      )}

      {stripeModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-[#1a2d45] rounded-2xl p-6 w-full max-w-md">
            <h3 className="text-white font-bold text-lg mb-1">{stripeModal.org.stripe_subscription_id ? 'Update' : 'Create'} Stripe Subscription</h3>
            <p className="text-[#8A9AB0] text-sm mb-4">{stripeModal.org.name}</p>
            <div className="space-y-4">
              <div>
                <label className="text-[#8A9AB0] text-xs mb-1 block">Billing Email <span className="text-[#C8622A]">*</span></label>
                <input type="email" value={stripeForm.email || ''} onChange={e => setStripeForm(p => ({ ...p, email: e.target.value }))}
                  placeholder="customer@example.com"
                  className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                {(stripeModal.admin?.email || stripeModal.org.billing_contact_email) && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {stripeModal.admin?.email && (
                      <button type="button" onClick={() => setStripeForm(p => ({ ...p, email: stripeModal.admin.email }))}
                        className={`text-xs px-2 py-1 rounded border transition-colors ${stripeForm.email === stripeModal.admin.email ? 'border-[#C8622A] text-[#C8622A] bg-[#C8622A]/10' : 'border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A] hover:text-[#C8622A]'}`}>
                        Admin: {stripeModal.admin.email}
                      </button>
                    )}
                    {stripeModal.org.billing_contact_email && (
                      <button type="button" onClick={() => setStripeForm(p => ({ ...p, email: stripeModal.org.billing_contact_email }))}
                        className={`text-xs px-2 py-1 rounded border transition-colors ${stripeForm.email === stripeModal.org.billing_contact_email ? 'border-[#C8622A] text-[#C8622A] bg-[#C8622A]/10' : 'border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A] hover:text-[#C8622A]'}`}>
                        Billing: {stripeModal.org.billing_contact_email}
                      </button>
                    )}
                  </div>
                )}
                <p className="text-[#8A9AB0] text-xs mt-1">Stripe will send the invoice to this address.</p>
              </div>
              <div>
                <label className="text-[#8A9AB0] text-xs mb-1 block">Street Address</label>
                <input type="text" value={stripeForm.address_line1 || ''} onChange={e => setStripeForm(p => ({ ...p, address_line1: e.target.value }))}
                  placeholder="123 Main St"
                  className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-1">
                  <label className="text-[#8A9AB0] text-xs mb-1 block">City</label>
                  <input type="text" value={stripeForm.address_city || ''} onChange={e => setStripeForm(p => ({ ...p, address_city: e.target.value }))}
                    placeholder="Chicago"
                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                </div>
                <div>
                  <label className="text-[#8A9AB0] text-xs mb-1 block">State</label>
                  <input type="text" value={stripeForm.address_state || ''} onChange={e => setStripeForm(p => ({ ...p, address_state: e.target.value }))}
                    placeholder="IL"
                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                </div>
                <div>
                  <label className="text-[#8A9AB0] text-xs mb-1 block">ZIP</label>
                  <input type="text" value={stripeForm.address_zip || ''} onChange={e => setStripeForm(p => ({ ...p, address_zip: e.target.value }))}
                    placeholder="60601"
                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#8A9AB0] text-xs mb-1 block">Payment Terms</label>
                  <select value={stripeForm.days_until_due ?? 30} onChange={e => setStripeForm(p => ({ ...p, days_until_due: parseInt(e.target.value) }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                    <option value={15}>Net 15</option>
                    <option value={30}>Net 30</option>
                    <option value={45}>Net 45</option>
                    <option value={60}>Net 60</option>
                  </select>
                </div>
                <div>
                  <label className="text-[#8A9AB0] text-xs mb-1 block">Payment Method</label>
                  <select value={stripeForm.preferred_payment_method || 'ACH'} onChange={e => setStripeForm(p => ({ ...p, preferred_payment_method: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                    <option value="ACH">ACH / Bank Transfer</option>
                    <option value="Credit Card">Credit Card (+3% fee)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[#8A9AB0] text-xs mb-2 block">Billing Interval</label>
                <div className="grid grid-cols-2 gap-2">
                  {['monthly', 'annual'].map(interval => (
                    <button key={interval} type="button"
                      onClick={() => setStripeForm(p => ({ ...p, billing_interval: interval, plan: interval === 'annual' ? 'Early Adopter' : p.plan }))}
                      className={`py-2 rounded-lg text-sm font-semibold border transition-colors ${stripeForm.billing_interval === interval ? 'border-[#C8622A] bg-[#C8622A]/10 text-[#C8622A]' : 'border-[#2a3d55] bg-[#0F1C2E] text-[#8A9AB0] hover:border-[#3a4d65]'}`}>
                      {interval === 'monthly' ? 'Monthly' : 'Annual'}
                      {interval === 'annual' && <span className="ml-1 text-xs text-green-400">Save ~17%</span>}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[#8A9AB0] text-xs mb-1 block">Base Plan</label>
                {stripeForm.billing_interval === 'annual' ? (
                  <select value={stripeForm.plan} onChange={e => setStripeForm(p => ({ ...p, plan: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                    <option value="Early Adopter">Early Adopter — $1,200/yr ($100/mo equivalent)</option>
                    <option value="Early Adopter - CRM/Designer Solo">Early Adopter - CRM/Designer Solo — $800/yr ($67/mo equivalent)</option>
                  </select>
                ) : (
                  <select value={stripeForm.plan} onChange={e => setStripeForm(p => ({ ...p, plan: e.target.value }))} className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                    <option value="Early Adopter">Early Adopter — $100/mo</option>
                    <option value="Designer Only">Designer Only — $49/mo</option>
                    <option value="Small Team">Small Team — $99/mo</option>
                    <option value="Team">Team — $149/mo</option>
                    <option value="Business">Business — $199/mo</option>
                  </select>
                )}
              </div>
              <div>
                <label className="text-[#8A9AB0] text-xs mb-1 block">Service Start Date</label>
                <input type="date" value={stripeForm.service_start_date || ''}
                  onChange={e => setStripeForm(p => ({ ...p, service_start_date: e.target.value }))}
                  className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
                <p className="text-[#8A9AB0] text-xs mt-1">Shown on the invoice. Defaults to 14 days from today.</p>
              </div>
              <label className="flex items-center gap-3 bg-[#0F1C2E] rounded-lg px-4 py-3 cursor-pointer">
                <input type="checkbox" checked={stripeForm.qboAddon} onChange={e => setStripeForm(p => ({ ...p, qboAddon: e.target.checked }))} className="w-4 h-4 rounded accent-[#C8622A]" />
                <div>
                  <p className="text-white text-sm font-medium">QuickBooks Add-on <span className="text-[#C8622A] font-semibold">+$25/mo</span></p>
                  <p className="text-[#8A9AB0] text-xs">Added as a separate line item on the same subscription</p>
                </div>
              </label>
              <div className="bg-[#0F1C2E] rounded-lg p-3 text-xs text-[#8A9AB0]">
                <p className="font-semibold text-white mb-1">What this does:</p>
                <p>• Creates or updates a Stripe customer for {stripeModal.org.name}</p>
                <p>• {stripeModal.org.stripe_subscription_id ? 'Updates the existing' : 'Creates a'} <span className="text-white font-semibold">{stripeForm.plan} {stripeForm.billing_interval === 'annual' ? '(annual)' : '(monthly)'}</span> subscription</p>
                <p>• Invoice will note service starts <span className="text-white font-semibold">{stripeForm.service_start_date ? new Date(stripeForm.service_start_date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '14 days from today'}</span></p>
                <p>• Stripe auto-sends invoices each billing cycle</p>
                <p>• Sets billing status to <span className="text-blue-400 font-semibold">pending</span> until payment is received</p>
              </div>
              {stripeResult && <div className={`rounded-lg px-4 py-3 text-sm font-semibold ${stripeResult.success ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>{stripeResult.message}</div>}
              <div className="flex gap-3 pt-2">
                <button onClick={() => { setStripeModal(null); setStripeResult(null) }} className="flex-1 py-2 text-[#8A9AB0] hover:text-white text-sm transition-colors">Cancel</button>
                <button onClick={createSubscription} disabled={creatingSubscription} className="flex-1 bg-[#C8622A] text-white py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">{creatingSubscription ? 'Saving...' : stripeModal.org.stripe_subscription_id ? 'Update Subscription' : 'Create Subscription'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── API KEYS ── */}
      {activeTab === 'admin' && <APIKeysPanel orgs={orgs} embedUsage={embedUsage} />}

      {activeTab === 'admin' && (
        <div className="space-y-6">
          {/* Add new superadmin */}
          <div className="bg-[#1a2d45] rounded-xl p-5">
            <p className="text-white font-semibold mb-1">Add Admin User</p>
            <p className="text-[#8A9AB0] text-xs mb-3">Enter the email of an existing ForgePt user to grant superadmin access.</p>
            <div className="flex gap-3 items-end">
              <div className="flex-1">
                <input
                  type="email"
                  value={saUserEmail}
                  onChange={e => { setSaUserEmail(e.target.value); setSaUserMsg('') }}
                  placeholder="user@example.com"
                  className="w-full bg-[#0F1C2E] border border-[#2a3d55] text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]"
                />
              </div>
              <button
                disabled={saUserWorking || !saUserEmail.trim()}
                onClick={async () => {
                  setSaUserWorking(true); setSaUserMsg('')
                  const { data, error } = await supabase.functions.invoke('superadmin-manage-sa-user', {
                    body: { sa_password: getSaPassword(), action: 'add', email: saUserEmail.trim() }
                  })
                  if (error || data?.error) setSaUserMsg(`Error: ${data?.error || error?.message}`)
                  else { setSaUserMsg('Access granted.'); setSaUserEmail(''); fetchData() }
                  setSaUserWorking(false)
                }}
                className="px-4 py-2 bg-[#C8622A] hover:bg-[#C8622A]/80 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {saUserWorking ? 'Working…' : 'Grant Access'}
              </button>
            </div>
            {saUserMsg && <p className={`text-xs mt-2 ${saUserMsg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{saUserMsg}</p>}
          </div>

          {/* Current admins */}
          <div className="bg-[#1a2d45] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2a3d55]">
              <p className="text-white font-semibold">Admin Users ({saUsers.length})</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#2a3d55]">
                  <th className="text-left px-5 py-3 text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Name</th>
                  <th className="text-left px-5 py-3 text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Email</th>
                  <th className="text-left px-5 py-3 text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Last Login</th>
                  <th className="text-left px-5 py-3 text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">Member Since</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {saUsers.map(u => (
                  <tr key={u.id} className="border-b border-[#0F1C2E]/60 hover:bg-[#0F1C2E]/30 transition-colors">
                    <td className="px-5 py-3 text-white font-medium">{u.full_name || '—'}</td>
                    <td className="px-5 py-3 text-[#8A9AB0]">{u.email}</td>
                    <td className="px-5 py-3 text-[#8A9AB0]">
                      {u.last_login
                        ? new Date(u.last_login).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
                        : 'Never'}
                    </td>
                    <td className="px-5 py-3 text-[#8A9AB0]">{u.created_at?.slice(0, 10)}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={async () => {
                          if (!confirm(`Remove superadmin access for ${u.email}?`)) return
                          setSaUserWorking(true)
                          const { data, error } = await supabase.functions.invoke('superadmin-manage-sa-user', {
                            body: { sa_password: getSaPassword(), action: 'remove', user_id: u.id }
                          })
                          if (error || data?.error) alert(data?.error || error?.message)
                          else fetchData()
                          setSaUserWorking(false)
                        }}
                        className="text-red-400 hover:text-red-300 text-xs font-medium transition-colors"
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Lock SuperAdmin */}
          <div className="flex justify-end">
            <button
              onClick={() => {
                saPasswordRef.current = ''
                setUnlocked(false)
              }}
              className="text-[#8A9AB0] hover:text-white text-sm transition-colors"
            >
              🔒 Lock SuperAdmin
            </button>
          </div>
        </div>
      )}

      {/* ── ROADMAP ── */}
      {activeTab === 'admin' && (
        <>
          <div className="flex justify-end mb-4">
            <button
              onClick={async () => {
                const result = await supabase.functions.invoke('superadmin-get-data', { body: { sa_password: getSaPassword() } })
                setRoadmapItems(result?.data?.roadmap_items || [])
              }}
              className="bg-[#2a3d55] text-[#8A9AB0] hover:text-white px-3 py-1.5 rounded-lg text-xs transition-colors"
            >
              ↻ Refresh
            </button>
          </div>
          <SAoadmapPanel
            items={roadmapItems}
            orgs={orgs}
            onStatusChange={async (id, status) => {
              const result = await supabase.functions.invoke('superadmin-manage-sa-user', {
                body: { sa_password: getSaPassword(), action: 'roadmap_update_status', id, status },
              })
              if (!result.error && !result.data?.error) {
                setRoadmapItems(prev => prev.map(i => i.id === id ? { ...i, status } : i))
              }
            }}
            onDelete={async (id) => {
              if (!window.confirm('Delete this roadmap item?')) return
              const result = await supabase.functions.invoke('superadmin-manage-sa-user', {
                body: { sa_password: getSaPassword(), action: 'roadmap_delete', id },
              })
              if (!result.error && !result.data?.error) {
                setRoadmapItems(prev => prev.filter(i => i.id !== id))
              }
            }}
            onCreate={async (item) => {
              const result = await supabase.functions.invoke('superadmin-manage-sa-user', {
                body: { sa_password: getSaPassword(), action: 'roadmap_insert', item },
              })
              if (!result.error && !result.data?.error && result.data?.data) {
                setRoadmapItems(prev => [result.data.data, ...prev])
              }
            }}
          />
        </>
      )}

    </div>
  )
}

// ─── SAoadmapPanel ─────────────────────────────────────────────────────────────
const SA_STATUS_META = {
  backlog:     { label: 'Backlog',     dot: 'bg-[#8A9AB0]',  badge: 'bg-[#8A9AB0]/20 text-[#8A9AB0]' },
  planned:     { label: 'Planned',     dot: 'bg-yellow-400', badge: 'bg-yellow-500/20 text-yellow-400' },
  in_progress: { label: 'In Progress', dot: 'bg-blue-400',   badge: 'bg-blue-500/20 text-blue-400' },
  released:    { label: 'Released',    dot: 'bg-green-400',  badge: 'bg-green-500/20 text-green-400' },
  declined:    { label: 'Declined',    dot: 'bg-red-400',    badge: 'bg-red-500/20 text-red-400' },
}
const SA_CATEGORY_COLORS = {
  feature:     'bg-blue-500/20 text-blue-400',
  product:     'bg-purple-500/20 text-purple-400',
  improvement: 'bg-yellow-500/20 text-yellow-400',
  bug_fix:     'bg-red-500/20 text-red-400',
}
const SA_CATEGORY_LABELS = { feature: 'Feature', product: 'Product', improvement: 'Improvement', bug_fix: 'Bug Fix' }
const SA_COLUMNS = ['backlog', 'planned', 'in_progress', 'released', 'declined']
const SA_NEXT = {
  backlog:     [{ v: 'planned', l: 'Approve' }, { v: 'declined', l: 'Decline' }],
  planned:     [{ v: 'in_progress', l: 'Start' }, { v: 'released', l: 'Release' }, { v: 'backlog', l: 'Back' }],
  in_progress: [{ v: 'released', l: 'Release' }, { v: 'planned', l: 'Back' }],
  released:    [{ v: 'in_progress', l: 'Reopen' }],
  declined:    [{ v: 'backlog', l: 'Reopen' }],
}

const BLANK_ITEM = { title: '', description: '', category: 'feature', status: 'backlog', target_quarter: '', org_id: '' }

function SAoadmapPanel({ items, orgs, onStatusChange, onDelete, onCreate }) {
  const [filter, setFilter] = useState('')
  const [orgFilter, setOrgFilter] = useState('')
  const [view, setView] = useState('board') // 'board' | 'list'
  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState(BLANK_ITEM)
  const [saving, setSaving] = useState(false)

  const orgMap = Object.fromEntries(orgs.map(o => [o.id, o.company_name]))

  const handleAdd = async () => {
    if (!addForm.title.trim()) return
    setSaving(true)
    await onCreate({
      title: addForm.title.trim(),
      description: addForm.description.trim() || null,
      category: addForm.category,
      status: addForm.status,
      target_quarter: addForm.target_quarter.trim() || null,
      org_id: addForm.org_id || null,
    })
    setAddForm(BLANK_ITEM)
    setShowAdd(false)
    setSaving(false)
  }

  const filtered = items.filter(i => {
    if (orgFilter && i.org_id !== orgFilter) return false
    if (filter && !i.title.toLowerCase().includes(filter.toLowerCase())) return false
    return true
  })

  const byStatus = (s) => filtered.filter(i => i.status === s)

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex items-center gap-3 flex-wrap">
        <input type="text" placeholder="Search items..." value={filter} onChange={e => setFilter(e.target.value)}
          className="bg-[#1a2d45] border border-[#2a3d55] text-white text-xs rounded-lg px-3 py-2 w-52 focus:outline-none focus:border-[#C8622A] placeholder-[#8A9AB0]" />
        <select value={orgFilter} onChange={e => setOrgFilter(e.target.value)}
          className="bg-[#1a2d45] border border-[#2a3d55] text-[#8A9AB0] text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A]">
          <option value="">All Organizations</option>
          {orgs.filter(o => items.some(i => i.org_id === o.id)).map(o => (
            <option key={o.id} value={o.id}>{o.company_name}</option>
          ))}
        </select>
        <div className="flex bg-[#1a2d45] border border-[#2a3d55] rounded-lg p-1 gap-1 ml-auto">
          <button onClick={() => setView('board')} className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${view === 'board' ? 'bg-[#C8622A] text-white' : 'text-[#8A9AB0] hover:text-white'}`}>Board</button>
          <button onClick={() => setView('list')}  className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${view === 'list'  ? 'bg-[#C8622A] text-white' : 'text-[#8A9AB0] hover:text-white'}`}>List</button>
        </div>
        <span className="text-[#8A9AB0] text-xs">{filtered.length} item{filtered.length !== 1 ? 's' : ''}</span>
        <button onClick={() => setShowAdd(s => !s)}
          className="px-3 py-1.5 bg-[#C8622A] text-white text-xs font-semibold rounded-lg hover:bg-[#b5571f] transition-colors">
          + Add Item
        </button>
      </div>

      {/* Add form */}
      {showAdd && (
        <div className="bg-[#1a2d45] border border-[#C8622A]/40 rounded-xl p-4 space-y-3">
          <p className="text-white text-sm font-semibold">New Roadmap Item</p>
          <div className="grid grid-cols-2 gap-3">
            <input
              placeholder="Title *"
              value={addForm.title}
              onChange={e => setAddForm(p => ({ ...p, title: e.target.value }))}
              className="col-span-2 bg-[#0F1C2E] border border-[#2a3d55] text-white text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A] placeholder-[#8A9AB0]"
            />
            <textarea
              placeholder="Description (optional)"
              value={addForm.description}
              onChange={e => setAddForm(p => ({ ...p, description: e.target.value }))}
              rows={2}
              className="col-span-2 bg-[#0F1C2E] border border-[#2a3d55] text-white text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A] placeholder-[#8A9AB0] resize-none"
            />
            <select value={addForm.category} onChange={e => setAddForm(p => ({ ...p, category: e.target.value }))}
              className="bg-[#0F1C2E] border border-[#2a3d55] text-[#8A9AB0] text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A]">
              <option value="feature">Feature</option>
              <option value="product">Product</option>
              <option value="improvement">Improvement</option>
              <option value="bug_fix">Bug Fix</option>
            </select>
            <select value={addForm.status} onChange={e => setAddForm(p => ({ ...p, status: e.target.value }))}
              className="bg-[#0F1C2E] border border-[#2a3d55] text-[#8A9AB0] text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A]">
              {Object.entries(SA_STATUS_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
            </select>
            <input
              placeholder="Target quarter (e.g. Q3 2026)"
              value={addForm.target_quarter}
              onChange={e => setAddForm(p => ({ ...p, target_quarter: e.target.value }))}
              className="bg-[#0F1C2E] border border-[#2a3d55] text-white text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A] placeholder-[#8A9AB0]"
            />
            <select value={addForm.org_id} onChange={e => setAddForm(p => ({ ...p, org_id: e.target.value }))}
              className="bg-[#0F1C2E] border border-[#2a3d55] text-[#8A9AB0] text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-[#C8622A]">
              <option value="">No org / Internal</option>
              {orgs.map(o => <option key={o.id} value={o.id}>{o.company_name}</option>)}
            </select>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => { setShowAdd(false); setAddForm(BLANK_ITEM) }}
              className="px-3 py-1.5 text-xs text-[#8A9AB0] hover:text-white transition-colors">Cancel</button>
            <button onClick={handleAdd} disabled={saving || !addForm.title.trim()}
              className="px-4 py-1.5 text-xs font-semibold bg-[#C8622A] text-white rounded-lg hover:bg-[#b5571f] disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
              {saving ? 'Saving…' : 'Add Item'}
            </button>
          </div>
        </div>
      )}

      {/* Board */}
      {view === 'board' && (
        <div className="grid grid-cols-5 gap-3">
          {SA_COLUMNS.map(status => {
            const meta = SA_STATUS_META[status]
            const col  = byStatus(status)
            return (
              <div key={status} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 mb-1">
                  <div className={`w-2 h-2 rounded-full ${meta.dot}`} />
                  <span className="text-xs font-semibold text-[#8A9AB0] uppercase tracking-wide">{meta.label}</span>
                  <span className="text-[#8A9AB0] text-xs ml-auto">{col.length}</span>
                </div>
                {col.length === 0 && (
                  <div className="border border-dashed border-[#2a3d55] rounded-xl p-3 text-center">
                    <p className="text-[#8A9AB0] text-xs">Empty</p>
                  </div>
                )}
                {col.map(item => (
                  <div key={item.id} className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl p-3 hover:border-[#C8622A]/30 transition-colors group">
                    <div className="flex items-start justify-between gap-1 mb-1.5">
                      <p className="text-white text-xs font-semibold leading-tight flex-1">{item.title}</p>
                      <button onClick={() => onDelete(item.id)} className="text-[#8A9AB0] hover:text-red-400 text-xs opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">✕</button>
                    </div>
                    {item.description && <p className="text-[#8A9AB0] text-xs mb-2 line-clamp-2">{item.description}</p>}
                    <div className="flex flex-wrap gap-1 mb-2">
                      <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${SA_CATEGORY_COLORS[item.category] || 'bg-[#2a3d55] text-[#8A9AB0]'}`}>
                        {SA_CATEGORY_LABELS[item.category] || item.category}
                      </span>
                      {item.target_quarter && (
                        <span className="text-xs px-1.5 py-0.5 rounded-full bg-[#C8622A]/10 text-[#C8622A] font-medium">{item.target_quarter}</span>
                      )}
                    </div>
                    {(item.requester?.full_name || item.org?.company_name) && (
                      <p className="text-[#8A9AB0] text-xs mb-2 truncate">
                        {item.requester?.full_name && <span>{item.requester.full_name}</span>}
                        {item.org?.company_name && <span className="text-[#C8622A]"> · {item.org.company_name}</span>}
                      </p>
                    )}
                    <div className="flex flex-col gap-1">
                      {(SA_NEXT[status] || []).map(m => (
                        <button key={m.v} onClick={() => onStatusChange(item.id, m.v)}
                          className="w-full text-left text-xs px-2 py-1 rounded-lg bg-[#0F1C2E] text-[#8A9AB0] hover:text-white hover:bg-[#2a3d55] transition-colors">
                          {m.l} →
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}

      {/* List */}
      {view === 'list' && (
        <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-[#0F1C2E] border-b border-[#2a3d55]">
              <tr>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Title</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Status</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Category</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Org</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Requested By</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Target</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2a3d55]/50">
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="text-center py-10 text-[#8A9AB0]">No items found.</td></tr>
              )}
              {filtered.map(item => {
                const meta = SA_STATUS_META[item.status] || SA_STATUS_META.backlog
                return (
                  <tr key={item.id} className="hover:bg-[#0F1C2E]/50 transition-colors">
                    <td className="px-4 py-3">
                      <p className="text-white font-semibold">{item.title}</p>
                      {item.description && <p className="text-[#8A9AB0] mt-0.5 line-clamp-1">{item.description}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <div className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        <span className={`px-2 py-0.5 rounded-full font-medium ${meta.badge}`}>{meta.label}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(SA_NEXT[item.status] || []).map(m => (
                          <button key={m.v} onClick={() => onStatusChange(item.id, m.v)}
                            className="px-1.5 py-0.5 rounded bg-[#0F1C2E] text-[#8A9AB0] hover:text-white transition-colors">
                            {m.l}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${SA_CATEGORY_COLORS[item.category] || 'bg-[#2a3d55] text-[#8A9AB0]'}`}>
                        {SA_CATEGORY_LABELS[item.category] || item.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#8A9AB0]">{item.org?.company_name || orgMap[item.org_id] || '-'}</td>
                    <td className="px-4 py-3 text-[#8A9AB0]">{item.requester?.full_name || '-'}</td>
                    <td className="px-4 py-3 text-[#C8622A] font-medium">{item.target_quarter || '-'}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => onDelete(item.id)} className="text-[#8A9AB0] hover:text-red-400 transition-colors">✕</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─── APIKeysPanel ─────────────────────────────────────────────────────────────
function APIKeysPanel({ orgs, embedUsage = {} }) {
  const [keys, setKeys] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('api_keys').select('*').order('created_at', { ascending: false })
      setKeys(data || [])
      setLoading(false)
    }
    load()
  }, [])

  const getOrgName = (orgId) => orgs.find(o => o.id === orgId)?.name || orgId

  const filtered = keys.filter(k => {
    if (!search) return true
    const q = search.toLowerCase()
    return k.name.toLowerCase().includes(q) || getOrgName(k.org_id).toLowerCase().includes(q)
  })

  const activeKeys = keys.filter(k => k.is_active)
  const usedLast30 = keys.filter(k => k.last_used_at && (Date.now() - new Date(k.last_used_at)) < 30 * 24 * 60 * 60 * 1000)

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-white font-bold text-lg">API Keys</h3>
          <p className="text-[#8A9AB0] text-sm mt-0.5">All API keys across all organizations</p>
        </div>
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search org or key name..."
          className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-1.5 text-sm w-64 focus:outline-none focus:border-[#C8622A] placeholder-[#4a5d75]" />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Total Keys', value: keys.length },
          { label: 'Active Keys', value: activeKeys.length },
          { label: 'Used Last 30 Days', value: usedLast30.length },
        ].map(s => (
          <div key={s.label} className="bg-[#1a2d45] rounded-xl p-4 border border-[#2a3d55]">
            <p className="text-[#8A9AB0] text-xs mb-1">{s.label}</p>
            <p className="text-white text-2xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <p className="text-[#8A9AB0] text-sm">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="bg-[#1a2d45] rounded-xl p-8 text-center border border-[#2a3d55]">
          <p className="text-[#8A9AB0]">{search ? 'No keys match your search.' : 'No API keys have been created yet.'}</p>
        </div>
      ) : (
        <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a3d55] bg-[#0F1C2E]">
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Organization</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Key Name</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Prefix</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Scopes</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Last Used</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Created</th>
                <th className="text-left px-4 py-3 text-[#8A9AB0] font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2a3d55]/50">
              {filtered.map(k => {
                const daysSinceUsed = k.last_used_at ? Math.floor((Date.now() - new Date(k.last_used_at)) / (1000 * 60 * 60 * 24)) : null
                return (
                  <tr key={k.id} className="hover:bg-[#0F1C2E]/30">
                    <td className="px-4 py-3 text-white font-medium">{getOrgName(k.org_id)}</td>
                    <td className="px-4 py-3 text-[#8A9AB0]">{k.name}</td>
                    <td className="px-4 py-3 font-mono text-[#8A9AB0] text-xs">{k.key_prefix}…</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {k.scopes.map(s => (
                          <span key={s} className="text-xs bg-[#C8622A]/15 text-[#C8622A] px-2 py-0.5 rounded font-medium">
                            {s.replace('read:', '')}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {k.last_used_at ? (
                        <span className={daysSinceUsed === 0 ? 'text-green-400' : daysSinceUsed <= 7 ? 'text-[#C8622A]' : 'text-[#8A9AB0]'}>
                          {daysSinceUsed === 0 ? 'Today' : `${daysSinceUsed}d ago`}
                        </span>
                      ) : (
                        <span className="text-[#4a5d75]">Never</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#8A9AB0] text-xs">{new Date(k.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded font-semibold ${k.is_active ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                        {k.is_active ? 'Active' : 'Revoked'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Embed Usage / Billing */}
      {Object.keys(embedUsage).length > 0 && (
        <div className="space-y-3">
          <div>
            <p className="text-white font-semibold text-sm">Embed Usage</p>
            <p className="text-[#8A9AB0] text-xs mt-0.5">Unique users and sessions per org — use this for billing.</p>
          </div>
          <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-[#0F1C2E] border-b border-[#2a3d55]">
                <tr>
                  <th className="text-left px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Organization</th>
                  <th className="text-right px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Unique Users (30d)</th>
                  <th className="text-right px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Unique Users (all)</th>
                  <th className="text-right px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Sessions (30d)</th>
                  <th className="text-right px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Sessions (all)</th>
                  <th className="text-right px-4 py-3 text-[#8A9AB0] font-semibold uppercase tracking-wide">Last Session</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a3d55]/50">
                {Object.entries(embedUsage)
                  .sort((a, b) => (b[1].sessions_30d - a[1].sessions_30d))
                  .map(([orgId, stats]) => {
                    const orgName = orgs.find(o => o.id === orgId)?.company_name || orgId.slice(0, 8) + '…'
                    return (
                      <tr key={orgId} className="hover:bg-[#0F1C2E]/50 transition-colors">
                        <td className="px-4 py-3 text-white font-medium">{orgName}</td>
                        <td className="px-4 py-3 text-right">
                          <span className={`font-bold ${stats.unique_users_30d > 0 ? 'text-[#C8622A]' : 'text-[#4a5d75]'}`}>
                            {stats.unique_users_30d}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-[#8A9AB0]">{stats.unique_users_total}</td>
                        <td className="px-4 py-3 text-right">
                          <span className={`font-bold ${stats.sessions_30d > 0 ? 'text-white' : 'text-[#4a5d75]'}`}>
                            {stats.sessions_30d}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-[#8A9AB0]">{stats.sessions_total}</td>
                        <td className="px-4 py-3 text-right text-[#8A9AB0]">
                          {stats.last_session ? new Date(stats.last_session).toLocaleDateString() : '—'}
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── GlobalProductStats ───────────────────────────────────────────────────────
function GlobalProductStats() {
  const [stats,      setStats]      = useState([])
  const [loading,    setLoading]    = useState(true)
  const [expanded,   setExpanded]   = useState(null) // manufacturer name
  const [products,   setProducts]   = useState([])
  const [loadingP,      setLoadingP]      = useState(false)
  const [editingProduct, setEditingProduct] = useState(null) // product being edited
  const [showAccessories, setShowAccessories] = useState(false)
  const [search, setSearch] = useState('')
  const [productSearch, setProductSearch] = useState('')

  const load = async () => {
      const PAGE = 1000
      let page = 0, all = []
      while (true) {
        const { data } = await supabase
          .from('global_products')
          .select('manufacturer, industry, is_active')
          .order('manufacturer')
          .range(page * PAGE, (page + 1) * PAGE - 1)
        if (!data || data.length === 0) break
        all = all.concat(data)
        if (data.length < PAGE) break
        page++
      }
      const grouped = {}
      all.forEach(p => {
        if (!grouped[p.manufacturer]) grouped[p.manufacturer] = { count: 0, industries: new Set(), active: 0 }
        grouped[p.manufacturer].count++
        grouped[p.manufacturer].industries.add(p.industry)
        if (p.is_active) grouped[p.manufacturer].active++
      })
      setStats(Object.entries(grouped)
        .map(([mfr, d]) => ({ manufacturer: mfr, count: d.count, active: d.active, industries: [...d.industries] }))
        .sort((a, b) => a.manufacturer.localeCompare(b.manufacturer)))
      setLoading(false)
    }

    const loadProducts = async (manufacturer) => {
      setLoadingP(true)
      const PAGE = 1000
      let page = 0, all = []
      while (true) {
        const { data } = await supabase
          .from('global_products')
          .select('*')
          .eq('manufacturer', manufacturer)
          .order('category').order('name')
          .range(page * PAGE, (page + 1) * PAGE - 1)
        if (!data || data.length === 0) break
        all = all.concat(data)
        if (data.length < PAGE) break
        page++
      }
      setProducts(all)
      setLoadingP(false)
    }
  useEffect(() => {
    load()
  }, [])

  if (loading) return (
    <div className="flex items-center justify-center py-8">
      <svg className="w-5 h-5 animate-spin text-[#C8622A]" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
      </svg>
    </div>
  )

  const total = stats.reduce((s, r) => s + r.count, 0)
  const filteredStats = (search.trim()
    ? stats.filter(r => r.manufacturer.toLowerCase().includes(search.toLowerCase()))
    : stats
  ).slice().sort((a, b) => a.manufacturer.localeCompare(b.manufacturer))
  const filteredProducts = productSearch.trim()
    ? products.filter(p =>
        (p.name || '').toLowerCase().includes(productSearch.toLowerCase()) ||
        (p.part_number || '').toLowerCase().includes(productSearch.toLowerCase()) ||
        (p.category || '').toLowerCase().includes(productSearch.toLowerCase())
      )
    : products

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-6 text-sm">
          <div><span className="text-[#8A9AB0]">Total products</span><span className="ml-2 text-white font-bold">{total.toLocaleString()}</span></div>
          <div><span className="text-[#8A9AB0]">Manufacturers</span><span className="ml-2 text-white font-bold">{stats.length}</span></div>
        </div>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search manufacturers…"
          className="bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-1.5 text-sm w-56 focus:outline-none focus:border-[#C8622A] placeholder-[#4a5d75]"
        />
      </div>

      <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#2a3d55] bg-[#0F1C2E]">
              <th className="text-left px-4 py-2.5 font-medium text-[#8A9AB0]">Manufacturer</th>
              <th className="text-left px-4 py-2.5 font-medium text-[#8A9AB0]">Industries</th>
              <th className="text-center px-4 py-2.5 font-medium text-[#8A9AB0]">Active</th>
              <th className="text-right px-4 py-2.5 font-medium text-[#8A9AB0]">Total</th>
              <th className="px-4 py-2.5"/>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2a3d55]/50">
            {filteredStats.map(row => (
              <>
                <tr key={row.manufacturer}
                  className="hover:bg-[#0F1C2E]/50 cursor-pointer"
                  onClick={() => {
                    if (expanded === row.manufacturer) {
                      setExpanded(null)
                      setProducts([])
                      setProductSearch('')
                    } else {
                      setExpanded(row.manufacturer)
                      setProductSearch('')
                      loadProducts(row.manufacturer)
                    }
                  }}>
                  <td className="px-4 py-2.5 text-white font-medium flex items-center gap-2">
                    <svg className={`w-3 h-3 text-[#8A9AB0] transition-transform ${expanded === row.manufacturer ? 'rotate-90' : ''}`}
                      fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7"/>
                    </svg>
                    {row.manufacturer}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {row.industries.map(ind => (
                        <span key={ind} className="text-xs px-1.5 py-0.5 rounded bg-[#2a3d55] text-[#8A9AB0] capitalize">
                          {ind.replace('_', ' ')}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-center text-green-400 font-medium">{row.active}</td>
                  <td className="px-4 py-2.5 text-right text-[#C8622A] font-bold">{row.count}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={async (e) => {
                        e.stopPropagation()
                        if (!window.confirm(`Delete ALL ${row.count} products from ${row.manufacturer}?`)) return
                        await supabase.from('global_products').delete().eq('manufacturer', row.manufacturer)
                        load()
                        setExpanded(null)
                        setProducts([])
                      }}
                      className="text-xs text-red-400 hover:text-red-300 transition-colors">
                      Delete All
                    </button>
                  </td>
                </tr>

                {/* Expanded product list */}
                {expanded === row.manufacturer && (
                  <tr key={`${row.manufacturer}-expanded`}>
                    <td colSpan={5} className="bg-[#0F1C2E] px-4 py-3">
                      {loadingP ? (
                        <div className="flex items-center gap-2 text-xs text-[#8A9AB0] py-2">
                          <svg className="w-4 h-4 animate-spin text-[#C8622A]" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                          </svg>
                          Loading products...
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <input
                            type="text"
                            value={productSearch}
                            onChange={e => setProductSearch(e.target.value)}
                            placeholder="Search by name, part number, or category…"
                            className="w-full bg-[#1a2d45] text-white border border-[#2a3d55] rounded-lg px-3 py-1.5 text-xs mb-2 focus:outline-none focus:border-[#C8622A] placeholder-[#4a5d75]"
                          />
                          <div className="max-h-64 overflow-y-auto space-y-1">
                          <div className="grid grid-cols-6 gap-2 text-xs text-[#8A9AB0] font-medium pb-1 border-b border-[#2a3d55] sticky top-0 bg-[#0F1C2E]">
                            <span>Part Number</span>
                            <span>Name</span>
                            <span className="col-span-2">Description</span>
                            <span>Category</span>
                            <span className="text-right">Actions</span>
                          </div>
                          {filteredProducts.map(p => (
                            <EditableProductRow
                              key={p.id}
                              product={p}
                              onSaved={() => { loadProducts(row.manufacturer); load() }}
                              onDelete={() => { loadProducts(row.manufacturer); load() }}
                              onEditAccessories={() => { setEditingProduct(p); setShowAccessories(true) }}
                            />
                          ))}
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </>
           ))}
          </tbody>
        </table>
      </div>

    {/* Accessories Editor Modal */}
    {showAccessories && editingProduct && (
      <AccessoriesEditor
        product={editingProduct}
        onClose={() => { setShowAccessories(false); setEditingProduct(null) }}
        onSaved={(updated) => {
          setProducts(prev => prev.map(p => p.id === updated.id ? updated : p))
          setShowAccessories(false)
          setEditingProduct(null)
        }}
      />
    )}
  </>
  )
}

// ─── EditableProductRow ───────────────────────────────────────────────────────
function EditableProductRow({ product, onSaved, onDelete, onEditAccessories }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm]       = useState({
    part_number:  product.part_number,
    name:         product.name,
    category:     product.category,
    manufacturer: product.manufacturer,
    description:  product.description || '',
    fov_angle:    product.specs?.fov_angle    || '',
    ir_range:     product.specs?.ir_range     || '',
    power_watts:  product.specs?.power_watts  || '',
    is_active:    product.is_active,
  })
  const [saving, setSaving] = useState(false)

  const CATEGORIES = [
    'Access Control Door','Access Control Enclosure','Access Reader','Air Sampling','Alarm Keypad','Alarm Panel',
    'Amplifier','Annunciator','Area of Rescue Annunciator','Area of Rescue Remote Master','Area of Rescue Station',
    'Audio Interface','Badging Station','Beam Detector','Bell','Body Worn Camera','Box Camera','Bullet Camera',
    'Cabinet Solar System','Cabinet System','Cable Tray','Ceiling Speaker','CO Detector','Code Blue Light','Code Blue Panel','Code Blue Phone',
    'Control Module','Controller','Corridor Light','Data Drop',
    'Display','Dome Camera','Dome Light','Door Contact','Door Holder','Door Operator','DSP','Duct Detector','Dual Tech Detector',
    'Explosion-Protected Camera','Exterior Siren','FACP','Firefighter Phone','Firefighter Phone Jack','Fisheye Camera',
    'Glass Break','Guard Tour','Heat Detector','Horn','Horn Strobe',
    'Intercom','Interior Siren','IR Illuminator',
    'KVM','LPR Camera','Lighting',
    'Mass Notification Speaker','Microphone','Modular Camera','Monitor Module','Motion Sensor','Multi-Lens Camera','Multi Sensor Camera',
    'Network','Nurse Call Controller','NVR',
    'Outlet','Panel','Panic Button','Patch Panel','Patient Station','PIR Detector',
    'PTZ Camera','Pull Cord Station','Pull Station',
    'Rack','Rack Server','Security Radar','Sensor','Server','Shock Sensor','Smoke Detector','Speaker','Staff Station','Strobe','Suppression Panel',
    'Tamper Switch','Thermal Camera','Thermostat','Thick Client','Thin Client','Turret Camera',
    'UPS','Video Decoder','Video Encoder','Waterflow Switch','Wireless Lock','Workstation',
    'Other'
  ]

  const inputClass = "w-full bg-[#0a1628] text-white border border-[#C8622A]/40 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-[#C8622A]"

  const handleSave = async () => {
    setSaving(true)
    await supabase.from('global_products').update({
      part_number:  form.part_number,
      name:         form.name,
      category:     form.category,
      manufacturer: form.manufacturer,
      description:  form.description || null,
      is_active:    form.is_active,
      specs: {
        ...product.specs,
        ...(form.fov_angle   ? { fov_angle:   parseFloat(form.fov_angle)   } : {}),
        ...(form.ir_range    ? { ir_range:    parseFloat(form.ir_range)    } : {}),
        ...(form.power_watts ? { power_watts: parseFloat(form.power_watts) } : {}),
      }
    }).eq('id', product.id)
    setSaving(false)
    setEditing(false)
    onSaved()
  }

  if (editing) return (
    <div className="flex flex-col gap-1.5 text-xs py-2 bg-[#1a2d45] rounded px-2 border border-[#C8622A]/30">
      <div className="grid grid-cols-6 gap-1.5">
        <input value={form.part_number}  onChange={e => setForm(p => ({ ...p, part_number: e.target.value }))}  className={inputClass} placeholder="Part #" />
        <input value={form.name}         onChange={e => setForm(p => ({ ...p, name: e.target.value }))}         className={inputClass} placeholder="Name" />
        <input value={form.description}  onChange={e => setForm(p => ({ ...p, description: e.target.value }))}  className={`${inputClass} col-span-2`} placeholder="Description" />
        <input value={form.manufacturer} onChange={e => setForm(p => ({ ...p, manufacturer: e.target.value }))} className={inputClass} placeholder="Manufacturer" />
        <select value={form.category}    onChange={e => setForm(p => ({ ...p, category: e.target.value }))}     className={inputClass}>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="flex gap-1.5 items-center justify-between">
        <div className="flex gap-1">
          <input value={form.fov_angle}   onChange={e => setForm(p => ({ ...p, fov_angle: e.target.value }))}   className={`${inputClass} w-16`} placeholder="FOV°" type="number" />
          <input value={form.ir_range}    onChange={e => setForm(p => ({ ...p, ir_range: e.target.value }))}    className={`${inputClass} w-16`} placeholder="IR ft" type="number" />
          <input value={form.power_watts} onChange={e => setForm(p => ({ ...p, power_watts: e.target.value }))} className={`${inputClass} w-16`} placeholder="Watts" type="number" />
        </div>
        <div className="flex gap-2">
          <button onClick={handleSave} disabled={saving} className="text-xs bg-[#C8622A] text-white px-3 py-1 rounded hover:bg-[#b5571f] transition-colors">
            {saving ? '…' : 'Save'}
          </button>
          <button onClick={() => setEditing(false)} className="text-xs text-[#8A9AB0] hover:text-white transition-colors">Cancel</button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="grid grid-cols-6 gap-2 text-xs py-1 hover:bg-[#1a2d45] rounded px-1 group">
      <span className="font-mono text-[#C8622A] truncate">{product.part_number}</span>
      <span className="text-white truncate">{product.name}</span>
      <span className="text-[#8A9AB0] truncate col-span-2">{product.description || <span className="text-[#4a5a6a] italic">—</span>}</span>
      <span className="text-[#8A9AB0]">{product.category}</span>
      <div className="flex items-center justify-end gap-2">
        <button onClick={() => setEditing(true)} className="text-xs text-[#8A9AB0] hover:text-white transition-colors opacity-0 group-hover:opacity-100">
          Edit
        </button>
        <button
          onClick={async () => {
            await supabase.from('global_products').update({ is_active: !product.is_active }).eq('id', product.id)
            onSaved()
          }}
          className={`text-xs ${product.is_active ? 'text-green-400' : 'text-[#4a5a6a]'} hover:text-white transition-colors`}>
          {product.is_active ? 'Active' : 'Inactive'}
        </button>
        <button onClick={onEditAccessories} className="text-xs text-[#C8622A] hover:text-white transition-colors">
          Accessories
        </button>
        <button
          onClick={async () => {
            if (!window.confirm(`Delete ${product.part_number}?`)) return
            await supabase.from('global_products').delete().eq('id', product.id)
            onDelete()
          }}
          className="text-red-400 hover:text-red-300 transition-colors">
          ✕
        </button>
      </div>
    </div>
  )
}

// ─── AddProductForm ───────────────────────────────────────────────────────────
function AddProductForm({ onAdded }) {
  const emptyRow = () => ({
    part_number: '', name: '', description: '', manufacturer: '', category: 'Dome Camera',
    industry: 'security', fov_angle: '', ir_range: '', power_watts: '', _id: Math.random()
  })

  const [rows,    setRows]    = useState([emptyRow()])
  const [saving,  setSaving]  = useState(false)
  const [success, setSuccess] = useState(null)
  const [error,   setError]   = useState(null)

  const CATEGORIES = [
    'Access Control Door','Access Control Enclosure','Access Reader','Air Sampling','Alarm Keypad','Alarm Panel',
    'Amplifier','Annunciator','Area of Rescue Annunciator','Area of Rescue Remote Master','Area of Rescue Station',
    'Audio Interface','Badging Station','Beam Detector','Bell','Body Worn Camera','Box Camera','Bullet Camera',
    'Cabinet Solar System','Cabinet System','Cable Tray','Ceiling Speaker','CO Detector','Code Blue Light','Code Blue Panel','Code Blue Phone',
    'Control Module','Controller','Corridor Light','Data Drop',
    'Display','Dome Camera','Dome Light','Door Contact','Door Holder','Door Operator','DSP','Duct Detector','Dual Tech Detector',
    'Explosion-Protected Camera','Exterior Siren','FACP','Firefighter Phone','Firefighter Phone Jack','Fisheye Camera',
    'Glass Break','Guard Tour','Heat Detector','Horn','Horn Strobe',
    'Intercom','Interior Siren','IR Illuminator',
    'KVM','LPR Camera','Lighting',
    'Mass Notification Speaker','Microphone','Modular Camera','Monitor Module','Motion Sensor','Multi-Lens Camera','Multi Sensor Camera',
    'Network','Nurse Call Controller','NVR',
    'Outlet','Panel','Panic Button','Patch Panel','Patient Station','PIR Detector',
    'PTZ Camera','Pull Cord Station','Pull Station',
    'Rack','Rack Server','Security Radar','Sensor','Server','Shock Sensor','Smoke Detector','Speaker','Staff Station','Strobe','Suppression Panel',
    'Tamper Switch','Thermal Camera','Thermostat','Thick Client','Thin Client','Turret Camera',
    'UPS','Video Decoder','Video Encoder','Waterflow Switch','Wireless Lock','Workstation',
    'Other'
  ]

  const INDUSTRIES = ['security','av','fire_alarm','low_voltage','hvac','electrical']

  const update = (idx, field, value) => {
    setRows(prev => prev.map((r, i) => i === idx ? { ...r, [field]: value } : r))
  }

  const addRow = () => setRows(prev => [...prev, emptyRow()])
  const removeRow = (idx) => setRows(prev => prev.filter((_, i) => i !== idx))

  const handleSave = async () => {
    const valid = rows.filter(r => r.part_number.trim() && r.manufacturer.trim())
    if (!valid.length) { setError('At least one product with part number and manufacturer required'); return }

    setSaving(true)
    setError(null)
    setSuccess(null)

    const toInsert = valid.map(r => ({
      part_number:  r.part_number.trim().toUpperCase(),
      name:         r.name.trim() || `${r.manufacturer.trim()} ${r.part_number.trim()}`,
      description:  r.description.trim() || null,
      manufacturer: r.manufacturer.trim(),
      category:     r.category,
      industry:     r.industry,
      is_active:    true,
      is_basic:     false,
      specs: {
        ...(r.fov_angle   ? { fov_angle:   parseFloat(r.fov_angle)   } : {}),
        ...(r.ir_range    ? { ir_range:    parseFloat(r.ir_range)    } : {}),
        ...(r.power_watts ? { power_watts: parseFloat(r.power_watts) } : {}),
      }
    }))

    const { error: err } = await supabase
      .from('global_products')
      .upsert(toInsert, { onConflict: 'part_number' })

    setSaving(false)
    if (err) { setError(err.message); return }
    setSuccess(`${valid.length} product${valid.length !== 1 ? 's' : ''} saved successfully`)
    setRows([emptyRow()])
    onAdded()
  }

  const inputClass = "w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-[#C8622A] placeholder-[#4a5a6a]"
  const selectClass = "w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-[#C8622A]"

  return (
    <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-xl p-5 mb-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-white font-bold text-sm">Add Products Manually</h3>
          <p className="text-[#8A9AB0] text-xs mt-0.5">Add one or more products directly — no Excel needed</p>
        </div>
        <button onClick={addRow}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2a3d55] text-white text-xs rounded-lg hover:bg-[#3a4d65] transition-colors">
          + Add Row
        </button>
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-12 gap-1.5 mb-1.5 px-1">
        {['Part Number *', 'Name', 'Description', 'Manufacturer *', 'Category', 'Industry', 'FOV°', 'IR ft', 'Watts', ''].map(h => (
          <div key={h} className={`text-[#8A9AB0] text-xs font-medium ${
            h === 'Part Number *'  ? 'col-span-2' :
            h === 'Name'           ? 'col-span-2' :
            h === 'Description'    ? 'col-span-2' :
            h === 'Manufacturer *' ? 'col-span-1' :
            h === 'Category'       ? 'col-span-1' :
            'col-span-1'
          }`}>{h}</div>
        ))}
      </div>

      {/* Rows */}
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={row._id} className="grid grid-cols-12 gap-1.5 items-center">
            <div className="col-span-2">
              <input placeholder="e.g. KT-400" value={row.part_number}
                onChange={e => update(idx, 'part_number', e.target.value)}
                className={inputClass} />
            </div>
            <div className="col-span-2">
              <input placeholder="e.g. 4-Door Controller" value={row.name}
                onChange={e => update(idx, 'name', e.target.value)}
                className={inputClass} />
            </div>
            <div className="col-span-2">
              <input placeholder="e.g. PNB-A6001 - 2MP Box AI camera" value={row.description}
                onChange={e => update(idx, 'description', e.target.value)}
                className={inputClass} />
            </div>
            <div className="col-span-1">
              <input placeholder="e.g. Kantech" value={row.manufacturer}
                onChange={e => update(idx, 'manufacturer', e.target.value)}
                className={inputClass} />
            </div>
            <div className="col-span-1">
              <select value={row.category} onChange={e => update(idx, 'category', e.target.value)}
                className={selectClass}>
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="col-span-1">
              <select value={row.industry} onChange={e => update(idx, 'industry', e.target.value)}
                className={selectClass}>
                {INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            </div>
            <div className="col-span-1">
              <input placeholder="90" value={row.fov_angle}
                onChange={e => update(idx, 'fov_angle', e.target.value)}
                className={inputClass} type="number" />
            </div>
            <div className="col-span-1">
              <input placeholder="30" value={row.ir_range}
                onChange={e => update(idx, 'ir_range', e.target.value)}
                className={inputClass} type="number" />
            </div>
            <div className="col-span-1">
              <input placeholder="7.5" value={row.power_watts}
                onChange={e => update(idx, 'power_watts', e.target.value)}
                className={inputClass} type="number" />
            </div>
            <div className="col-span-1 flex justify-center">
              {rows.length > 1 && (
                <button onClick={() => removeRow(idx)}
                  className="text-red-400 hover:text-red-300 transition-colors text-xs">✕</button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between mt-4 pt-4 border-t border-[#2a3d55]">
        <div>
          {error   && <p className="text-red-400 text-xs">{error}</p>}
          {success && <p className="text-green-400 text-xs">{success}</p>}
        </div>
        <button onClick={handleSave} disabled={saving}
          className="px-4 py-2 bg-[#C8622A] text-white text-sm font-semibold rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
          {saving ? 'Saving...' : `Save ${rows.filter(r => r.part_number).length || ''} Product${rows.filter(r => r.part_number).length !== 1 ? 's' : ''}`}
        </button>
      </div>
    </div>
  )
}