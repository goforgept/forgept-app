import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import * as XLSX from 'xlsx'
import PricingTiersModal from '../components/PricingTiersModal'
import { useProfile } from '../context/ProfileContext'
import { SUBSCRIPTION_TERMS, termLabel, subscriptionTerm } from '../lib/pricingTiers'
import { parseSpecUrl, safeSpecUrl, specDomain } from '../lib/specSheet'

const emptyForm = {
  name: '', part_number: '', description: '', category: '',
  unit: 'ea', msrp: '', your_cost: '', default_markup_percent: '35', discountable: true,
  // Manufacturer subscriptions: each term is its own SKU — '' = one-time, else the prepaid term in months
  term_months: '',
  spec_sheet_url: '',
}

export default function Catalog({ isAdmin, featureProposals = true, featureCRM = false }) {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [orgId, setOrgId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [uploadFileName, setUploadFileName] = useState(null)
  const [uploadedCount, setUploadedCount] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState(emptyForm)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [showTiers, setShowTiers] = useState(false)
  const { profile } = useProfile()
  // Manufacturers price everything as MSRP minus a partner-tier discount, so cost/markup don't apply
  const isMfr = profile?.organizations?.org_type === 'manufacturer'
  // Drop cost/markup from what manufacturers save, so any stored values are left untouched
  const withoutCost = (row) => { if (!isMfr) return row; const { your_cost: _c, default_markup_percent: _m, ...rest } = row; return rest }
  // Form → products row. Subscription fields are manufacturer-only.
  // Spec sheet link: only sent when there is one (or the product already has the column), so the catalog
  // keeps working before the database update has run.
  const toRow = (f, { hasSpecColumn = false } = {}) => {
    const { term_months, spec_sheet_url, ...rest } = f
    const spec = parseSpecUrl(spec_sheet_url).url
    const row = withoutCost({
      ...rest,
      ...(spec || hasSpecColumn ? { spec_sheet_url: spec } : {}),
      msrp: parseFloat(f.msrp) || null,
      your_cost: parseFloat(f.your_cost) || null,
      default_markup_percent: parseFloat(f.default_markup_percent) || 35,
    })
    if (!isMfr) return row
    const m = parseInt(term_months) || null
    return { ...row, is_subscription: !!m, term_months: m }
  }
  const formFromProduct = (p) => ({
    name: p.name, part_number: p.part_number || '', description: p.description || '', category: p.category || '', unit: p.unit || 'ea',
    msrp: p.msrp || '', your_cost: p.your_cost || '', default_markup_percent: p.default_markup_percent || '35', discountable: p.discountable !== false,
    term_months: subscriptionTerm(p) || '',
    spec_sheet_url: p.spec_sheet_url || '',
  })
  const specError = (f) => parseSpecUrl(f.spec_sheet_url).error
  // Link field with a live check: shows where the link goes, or why it's refused
  const specInput = (f, setF, small = false, id) => {
    const err = specError(f)
    const href = !err && parseSpecUrl(f.spec_sheet_url).url
    return (
      <div>
        <input id={id} type="url" inputMode="url" value={f.spec_sheet_url || ''} placeholder="https://… spec sheet link (optional)"
          onChange={e => setF(prev => ({ ...prev, spec_sheet_url: e.target.value }))}
          className={`w-full bg-fp-inset text-fp-text border rounded ${small ? 'px-2 py-1 text-xs' : 'rounded-lg px-3 py-2 text-sm'} focus:outline-none ${err ? 'border-red-400' : 'border-fp-border focus:border-fp-brand'}`} />
        {err ? <p className="text-red-400 text-xs mt-1">{err}</p>
          : href ? <p className="text-fp-muted text-xs mt-1">Goes to <span className="text-fp-text">{specDomain(href)}</span> · <a href={href} target="_blank" rel="noopener noreferrer" className="text-fp-brand hover:underline">Test link ↗</a></p>
          : null}
      </div>
    )
  }
  const termSelect = (f, setF, small = false) => (
    <select value={f.term_months || ''} onChange={e => setF(prev => ({ ...prev, term_months: e.target.value }))} aria-label="Billing"
      className={`${small ? 'px-1 py-0.5 text-xs' : 'px-3 py-2 text-sm'} bg-fp-inset text-fp-text border border-fp-border rounded focus:outline-none focus:border-fp-brand`}>
      <option value="">One-time</option>
      {SUBSCRIPTION_TERMS.map(m => <option key={m} value={m}>Subscription · {termLabel(m)}</option>)}
    </select>
  )

  useEffect(() => { fetchData() }, [])

  const fetchData = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id')
      .eq('id', user.id)
      .single()
    if (!profile?.org_id) { setLoading(false); return }
    setOrgId(profile.org_id)
    const { data } = await supabase
      .from('products')
      .select('*')
      .eq('org_id', profile.org_id)
      .eq('active', true)
      .order('name', { ascending: true })
    setProducts(data || [])
    setLoading(false)
  }

  const handleAdd = async () => {
    if (!form.name) { setError('Product name is required'); return }
    if (specError(form)) { setError(`Spec sheet link: ${specError(form)}`); return }
    setSaving(true)
    setError(null)
    const { error } = await supabase.from('products').insert({ ...toRow(form), org_id: orgId })
    if (error) { setError(error.message); setSaving(false); return }
    setSuccess('Product added')
    setForm(emptyForm)
    setShowForm(false)
    fetchData()
    setSaving(false)
  }

  const handleEdit = async (id) => {
    if (specError(editForm)) { setError(`Spec sheet link: ${specError(editForm)}`); return }
    const orig = products.find(p => p.id === id)
    const { error } = await supabase.from('products').update(toRow(editForm, { hasSpecColumn: !!orig && 'spec_sheet_url' in orig })).eq('id', id)
    if (error) { setError(error.message); return }
    setSuccess('Product updated')
    setEditingId(null)
    fetchData()
  }

  const handleDelete = async (id) => {
    await supabase.from('products').update({ active: false }).eq('id', id)
    setProducts(prev => prev.filter(p => p.id !== id))
  }

  const downloadTemplate = () => {
    const headers = isMfr
      ? ['Name', 'Part Number', 'Description', 'Category', 'Unit', 'MSRP', 'Discountable', 'Term (years)', 'Spec Sheet URL']
      : ['Name', 'Part Number', 'Description', 'Category', 'Unit', 'MSRP', 'Your Cost', 'Default Markup %', 'Discountable', 'Spec Sheet URL']
    const example = isMfr
      ? ['Example Product', 'SKU-001', 'Product description', 'Hardware', 'ea', '100.00', 'Yes', '', 'https://www.example.com/spec-sheet.pdf']
      : ['Example Product', 'SKU-001', 'Product description', 'Hardware', 'ea', '100.00', '50.00', '35', 'Yes', 'https://www.example.com/spec-sheet.pdf']
    const ws = XLSX.utils.aoa_to_sheet([headers, example])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Catalog')
    XLSX.writeFile(wb, 'ForgePt_Catalog_Template.xlsx')
  }

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { setError('File must be under 10 MB'); return }
    setUploadFileName(file.name)
    setUploading(true)
    setError(null)

    const reader = new FileReader()
    reader.onload = async (evt) => {
      const workbook = XLSX.read(evt.target.result, { type: 'binary', cellText: false, cellDates: true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false })

      const clean = (val) => {
        if (!val) return ''
        return String(val).replace(/[$,%]/g, '').replace(/,/g, '').trim()
      }

      // Manufacturers: a "Term (years)" column makes the SKU a subscription (1, "3 yr", "36 mo"); blank = one-time
      const subscriptionFromRow = (r) => {
        const raw = String(r['Term (years)'] ?? r['Term'] ?? r['term'] ?? r['Term (months)'] ?? r['term_months'] ?? '').toLowerCase()
        const n = parseFloat(raw)
        const m = !(n > 0) ? null : (/mo/.test(raw) || 'term (months)' in r || n > 10) ? Math.round(n) : Math.round(n * 12)
        // Same keys on every row so the bulk insert never mixes column sets
        return { is_subscription: !!m, term_months: m }
      }

      // Spec sheet links: same check as the form; bad ones are dropped (and counted), never saved
      let badLinks = 0
      const specFromRow = (r) => {
        const { url, error } = parseSpecUrl(r['Spec Sheet URL'] ?? r['Spec Sheet'] ?? r['spec_sheet_url'] ?? '')
        if (error) badLinks++
        return url || null
      }
      const named = rows.filter(r => r['Name'] || r['name'])
      const specs = named.map(specFromRow)
      const anySpec = specs.some(Boolean)
      const parsed = named.map((r, idx) => withoutCost({
        org_id: orgId,
        name: r['Name'] || r['name'] || '',
        part_number: r['Part Number'] || r['part_number'] || '',
        description: r['Description'] || r['description'] || '',
        category: r['Category'] || r['category'] || '',
        unit: r['Unit'] || r['unit'] || 'ea',
        msrp: parseFloat(clean(r['MSRP'] || r['msrp'])) || null,
        // Blank = discountable; "No"/"N"/"False" = always sells at MSRP (training, services)
        discountable: !/^(no|n|false|0)$/i.test(String(r['Discountable'] ?? r['discountable'] ?? '').trim()),
        your_cost: parseFloat(clean(r['Your Cost'] || r['your_cost'])) || null,
        default_markup_percent: parseFloat(clean(r['Default Markup %'] || r['default_markup_percent'])) || 35,
        active: true,
        ...(isMfr ? subscriptionFromRow(r) : {}),
        // Same keys on every row; only sent when the file has links
        ...(anySpec ? { spec_sheet_url: specs[idx] } : {}),
      }))

      if (parsed.length > 0) {
        const { error } = await supabase.from('products').insert(parsed)
        if (error) { setError(error.message); setUploading(false); return }
        setUploadedCount(parsed.length)
        setSuccess(`${parsed.length} products imported successfully${badLinks ? ` · ${badLinks} spec sheet link${badLinks === 1 ? '' : 's'} skipped (not a valid web address)` : ''}`)
        fetchData()
      }
      setUploading(false)
    }
    reader.readAsBinaryString(file)
  }

  const categories = [...new Set(products.map(p => p.category).filter(Boolean))]

  const filtered = products.filter(p => {
    const q = search.toLowerCase()
    const matchSearch = !q || p.name.toLowerCase().includes(q) ||
      (p.part_number || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q)
    const matchCategory = !filterCategory || p.category === filterCategory
    return matchSearch && matchCategory
  })

  const fmt = (num) => num != null ? `$${Number(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'

  const fields = [
    ['name', 'Product Name', true],
    ['part_number', 'Part Number', false],
    ['description', 'Description', false],
    ['category', 'Category', false],
    ['unit', 'Unit', false],
    ['msrp', 'MSRP', false],
    ...(isMfr ? [] : [
      ['your_cost', 'Your Cost', false],
      ['default_markup_percent', 'Default Markup %', false],
    ]),
  ]

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} />

      <div className="flex-1 p-6 space-y-6 min-w-0">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">Product Catalog</h2>
            <p className="text-fp-muted text-sm mt-0.5">{products.length} products</p>
          </div>
          <div className="flex gap-2 flex-wrap justify-end">
            <button onClick={() => setShowTiers(true)} className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors">
              Partner Tiers
            </button>
            <button onClick={downloadTemplate} className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors">
              ↓ Template
            </button>
            <label className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors cursor-pointer">
              {uploading ? 'Uploading...' : '↑ Import CSV/Excel'}
              <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
            </label>
            <button onClick={() => { setShowForm(!showForm); setError(null) }} className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
              {showForm ? 'Cancel' : '+ Add Product'}
            </button>
          </div>
        </div>

        {success && <p className="text-green-400 text-sm">{success}</p>}
        {error && <p className="text-red-400 text-sm">{error}</p>}

        {showForm && (
          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold mb-4">New Product</h3>
            <div className="grid grid-cols-3 gap-4 mb-4">
              {fields.map(([field, label, required]) => (
                <div key={field}>
                  <label className="text-fp-muted text-xs mb-1 block">{label}{required && <span className="text-[#C8622A]"> *</span>}</label>
                  <input type="text" value={form[field]} onChange={e => setForm(prev => ({ ...prev, [field]: e.target.value }))}
                    className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                </div>
              ))}
            </div>
            <div className="mb-4">
              <label htmlFor="new-product-spec" className="text-fp-muted text-xs mb-1 block">Spec Sheet Link</label>
              {specInput(form, setForm, false, 'new-product-spec')}
            </div>
            <label className="flex items-center gap-2 text-fp-text text-sm mb-4 cursor-pointer">
              <input type="checkbox" checked={form.discountable !== false} onChange={e => setForm(prev => ({ ...prev, discountable: e.target.checked }))} />
              Partner tier discounts apply <span className="text-fp-muted text-xs">(untick for training, services or anything always sold at MSRP)</span>
            </label>
            {isMfr && (
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <label className="text-fp-text text-sm" htmlFor="new-product-term">Billing</label>
                <span id="new-product-term">{termSelect(form, setForm)}</span>
                <span className="text-fp-muted text-xs">Subscription = prepaid term billed in full at MSRP, auto-renews for the same term. Make each term its own SKU.</span>
              </div>
            )}
            <button onClick={handleAdd} disabled={saving || !form.name}
              className="bg-fp-brand text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Product'}
            </button>
          </div>
        )}

        <div className="flex gap-3">
          <input type="text" placeholder="Search products, part numbers..." value={search} onChange={e => setSearch(e.target.value)}
            className="flex-1 bg-fp-card text-fp-text border border-fp-border rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]" />
          <select value={filterCategory} onChange={e => setFilterCategory(e.target.value)}
            className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand">
            <option value="">All Categories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className="bg-fp-card rounded-xl p-6">
          <h3 className="text-fp-text font-bold mb-4">All Products ({filtered.length})</h3>
          {loading ? (
            // Skeleton rows — keeps layout stable while data loads, no full-page blank
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex gap-4 animate-pulse">
                  <div className="h-4 bg-fp-inset rounded w-1/3" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-fp-muted mb-2">No products yet.</p>
              <p className="text-fp-muted text-sm">Import your pricebook using the Excel template or add products manually.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-fp-border">
                    {(isMfr ? ['Name', 'Part #', 'Category', 'Unit', 'MSRP', 'Discountable', ''] : ['Name', 'Part #', 'Category', 'Unit', 'MSRP', 'Your Cost', 'Markup %', 'Discountable', '']).map(h => (
                      <th key={h} className="text-fp-muted text-left py-2 pr-4 font-normal text-xs">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(p => (
                    editingId === p.id ? (
                      <tr key={p.id} className="border-b border-fp-border/30">
                        {['name', 'part_number', 'category', 'unit', 'msrp', ...(isMfr ? [] : ['your_cost', 'default_markup_percent'])].map(field => (
                          <td key={field} className="pr-2 py-1">
                            <input type="text" value={editForm[field]} onChange={e => setEditForm(prev => ({ ...prev, [field]: e.target.value }))}
                              className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                            {field === 'msrp' && isMfr && <div className="mt-1">{termSelect(editForm, setEditForm, true)}</div>}
                            {field === 'part_number' && <div className="mt-1 min-w-[180px]">{specInput(editForm, setEditForm, true)}</div>}
                          </td>
                        ))}
                        <td className="pr-2 py-1">
                          <select aria-label="Discountable" value={editForm.discountable !== false ? 'yes' : 'no'}
                            onChange={e => setEditForm(prev => ({ ...prev, discountable: e.target.value === 'yes' }))}
                            className="bg-fp-inset text-fp-text border border-fp-border rounded px-1 py-1 text-xs focus:outline-none focus:border-fp-brand">
                            <option value="yes">Yes</option>
                            <option value="no">MSRP only</option>
                          </select>
                        </td>
                        <td className="py-1">
                          <div className="flex gap-2">
                            <button onClick={() => handleEdit(p.id)} className="text-[#C8622A] hover:text-fp-text text-xs transition-colors">Save</button>
                            <button onClick={() => setEditingId(null)} className="text-fp-muted hover:text-fp-text text-xs transition-colors">Cancel</button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr key={p.id} className="border-b border-fp-border/30 hover:bg-fp-inset/30 transition-colors">
                        <td className="text-fp-text py-3 pr-4 font-medium">{p.name}</td>
                        <td className="text-fp-muted py-3 pr-4">
                          {p.part_number || '—'}
                          {safeSpecUrl(p.spec_sheet_url) && (
                            <a href={safeSpecUrl(p.spec_sheet_url)} target="_blank" rel="noopener noreferrer" title={specDomain(p.spec_sheet_url)}
                              className="block text-blue-500 hover:underline text-xs">Spec sheet ↗</a>
                          )}
                        </td>
                        <td className="text-fp-muted py-3 pr-4">{p.category || '—'}</td>
                        <td className="text-fp-muted py-3 pr-4">{p.unit || 'ea'}</td>
                        <td className="text-fp-text py-3 pr-4">
                          {fmt(p.msrp)}
                          {isMfr && subscriptionTerm(p) && <div className="text-blue-400 text-xs whitespace-nowrap">Subscription · {termLabel(subscriptionTerm(p))}</div>}
                        </td>
                        {!isMfr && <td className="text-[#C8622A] py-3 pr-4 font-semibold">{fmt(p.your_cost)}</td>}
                        {!isMfr && <td className="text-fp-muted py-3 pr-4">{p.default_markup_percent ? `${p.default_markup_percent}%` : '—'}</td>}
                        <td className="py-3 pr-4 text-xs">{p.discountable === false ? <span className="text-yellow-400">MSRP only</span> : <span className="text-fp-muted">Yes</span>}</td>
                        <td className="py-3">
                          <div className="flex gap-3">
                            <button onClick={() => { setEditingId(p.id); setEditForm(formFromProduct(p)) }}
                              className="text-fp-muted hover:text-fp-text text-xs transition-colors">Edit</button>
                            <button onClick={() => handleDelete(p.id)} className="text-fp-muted hover:text-red-400 text-xs transition-colors">Delete</button>
                          </div>
                        </td>
                      </tr>
                    )
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {showTiers && <PricingTiersModal orgId={orgId} isAdmin={isAdmin} categories={categories} onClose={() => setShowTiers(false)} />}
    </div>
  )
}