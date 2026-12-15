import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import * as XLSX from 'xlsx'
import PricingTiersModal from '../components/PricingTiersModal'
import { useProfile } from '../context/ProfileContext'
import { SUBSCRIPTION_TERMS, termLabel, termPricesOf } from '../lib/pricingTiers'

const emptyForm = {
  name: '', part_number: '', description: '', category: '',
  unit: 'ea', msrp: '', your_cost: '', default_markup_percent: '35', discountable: true,
  // Manufacturer subscriptions: an MSRP per prepaid term (form-only keys, saved as term_prices)
  is_subscription: false, term_12: '', term_36: '', term_60: '',
}
const TERM_KEYS = ['term_12', 'term_36', 'term_60']
const money = (v) => parseFloat(String(v ?? '').replace(/[$,]/g, '')) || 0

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
  // Form → products row. Subscription fields are manufacturer-only; a subscription's MSRP is its shortest term's price.
  const toRow = (f) => {
    const { is_subscription, term_12, term_36, term_60, ...rest } = f
    const row = withoutCost({
      ...rest,
      msrp: parseFloat(f.msrp) || null,
      your_cost: parseFloat(f.your_cost) || null,
      default_markup_percent: parseFloat(f.default_markup_percent) || 35,
    })
    if (!isMfr) return row
    const terms = {}
    ;[[12, term_12], [36, term_36], [60, term_60]].forEach(([m, v]) => { if (money(v) > 0) terms[m] = money(v) })
    const sub = !!is_subscription && Object.keys(terms).length > 0
    return { ...row, is_subscription: sub, term_prices: sub ? terms : null, ...(sub ? { msrp: terms[Object.keys(terms)[0]] } : {}) }
  }
  const formFromProduct = (p) => {
    const t = termPricesOf(p)
    return {
      name: p.name, part_number: p.part_number || '', description: p.description || '', category: p.category || '', unit: p.unit || 'ea',
      msrp: p.msrp || '', your_cost: p.your_cost || '', default_markup_percent: p.default_markup_percent || '35', discountable: p.discountable !== false,
      is_subscription: !!p.is_subscription, term_12: t[12] || '', term_36: t[36] || '', term_60: t[60] || '',
    }
  }
  const termInputs = (f, setF, small = false) => (
    <div className={`flex gap-2 ${small ? '' : 'flex-wrap'}`}>
      {SUBSCRIPTION_TERMS.map(m => (
        <label key={m} className="flex flex-col text-fp-muted text-xs">
          {small ? termLabel(m) : `MSRP ${termLabel(m)}`}
          <input type="text" inputMode="decimal" value={f[`term_${m}`]} onChange={e => setF(prev => ({ ...prev, [`term_${m}`]: e.target.value }))}
            placeholder="—" className={`${small ? 'w-20 px-2 py-1 text-xs' : 'w-28 px-3 py-2 text-sm'} bg-fp-inset text-fp-text border border-fp-border rounded focus:outline-none focus:border-fp-brand`} />
        </label>
      ))}
    </div>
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
    setSaving(true)
    setError(null)
    if (isMfr && form.is_subscription && !TERM_KEYS.some(k => money(form[k]) > 0)) { setError('Enter a price for at least one term'); setSaving(false); return }
    const { error } = await supabase.from('products').insert({ ...toRow(form), org_id: orgId })
    if (error) { setError(error.message); setSaving(false); return }
    setSuccess('Product added')
    setForm(emptyForm)
    setShowForm(false)
    fetchData()
    setSaving(false)
  }

  const handleEdit = async (id) => {
    if (isMfr && editForm.is_subscription && !TERM_KEYS.some(k => money(editForm[k]) > 0)) { setError('Enter a price for at least one term'); return }
    const { error } = await supabase.from('products').update(toRow(editForm)).eq('id', id)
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
      ? ['Name', 'Part Number', 'Description', 'Category', 'Unit', 'MSRP', 'Discountable', 'Subscription', 'MSRP 1yr', 'MSRP 3yr', 'MSRP 5yr']
      : ['Name', 'Part Number', 'Description', 'Category', 'Unit', 'MSRP', 'Your Cost', 'Default Markup %', 'Discountable']
    const example = isMfr
      ? ['Example Product', 'SKU-001', 'Product description', 'Hardware', 'ea', '100.00', 'Yes', '', '', '', '']
      : ['Example Product', 'SKU-001', 'Product description', 'Hardware', 'ea', '100.00', '50.00', '35', 'Yes']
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

      // Manufacturers: "MSRP 1yr / 3yr / 5yr" columns make it a subscription (or "Subscription" = Yes with term prices)
      const subscriptionFromRow = (r) => {
        const terms = {}
        ;[[12, ['MSRP 1yr', 'MSRP 1 yr', '1yr', '1 Year']], [36, ['MSRP 3yr', 'MSRP 3 yr', '3yr', '3 Year']], [60, ['MSRP 5yr', 'MSRP 5 yr', '5yr', '5 Year']]]
          .forEach(([m, keys]) => { const v = parseFloat(clean(keys.map(k => r[k]).find(x => x !== undefined && x !== ''))); if (v > 0) terms[m] = v })
        const flagged = String(r['Subscription'] ?? r['subscription'] ?? '').trim()
        const sub = Object.keys(terms).length > 0 && !/^(no|n|false|0)$/i.test(flagged)
        // Same keys on every row so the bulk insert never mixes column sets
        return sub ? { is_subscription: true, term_prices: terms, msrp: terms[Object.keys(terms)[0]] } : { is_subscription: false, term_prices: null }
      }

      const parsed = rows.filter(r => r['Name'] || r['name']).map(r => withoutCost({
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
      }))

      if (parsed.length > 0) {
        const { error } = await supabase.from('products').insert(parsed)
        if (error) { setError(error.message); setUploading(false); return }
        setUploadedCount(parsed.length)
        setSuccess(`${parsed.length} products imported successfully`)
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
              {fields.filter(([field]) => !(isMfr && form.is_subscription && field === 'msrp')).map(([field, label, required]) => (
                <div key={field}>
                  <label className="text-fp-muted text-xs mb-1 block">{label}{required && <span className="text-[#C8622A]"> *</span>}</label>
                  <input type="text" value={form[field]} onChange={e => setForm(prev => ({ ...prev, [field]: e.target.value }))}
                    className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-fp-text text-sm mb-4 cursor-pointer">
              <input type="checkbox" checked={form.discountable !== false} onChange={e => setForm(prev => ({ ...prev, discountable: e.target.checked }))} />
              Partner tier discounts apply <span className="text-fp-muted text-xs">(untick for training, services or anything always sold at MSRP)</span>
            </label>
            {isMfr && (
              <div className="mb-4 space-y-2">
                <label className="flex items-center gap-2 text-fp-text text-sm cursor-pointer">
                  <input type="checkbox" checked={!!form.is_subscription} onChange={e => setForm(prev => ({ ...prev, is_subscription: e.target.checked }))} />
                  Subscription <span className="text-fp-muted text-xs">(prepaid term, billed in full, auto-renews for the same term — leave a term blank if you don't sell it)</span>
                </label>
                {form.is_subscription && termInputs(form, setForm)}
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
                            {field === 'msrp' && isMfr && editForm.is_subscription ? termInputs(editForm, setEditForm, true) : (
                            <input type="text" value={editForm[field]} onChange={e => setEditForm(prev => ({ ...prev, [field]: e.target.value }))}
                              className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                            )}
                          </td>
                        ))}
                        <td className="pr-2 py-1 text-center">
                          <input type="checkbox" aria-label="Discountable" checked={editForm.discountable !== false} onChange={e => setEditForm(prev => ({ ...prev, discountable: e.target.checked }))} />
                          {isMfr && (
                            <label className="flex items-center justify-center gap-1 text-fp-muted text-xs mt-1 cursor-pointer whitespace-nowrap">
                              <input type="checkbox" checked={!!editForm.is_subscription} onChange={e => setEditForm(prev => ({ ...prev, is_subscription: e.target.checked }))} />
                              Subscription
                            </label>
                          )}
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
                        <td className="text-fp-muted py-3 pr-4">{p.part_number || '—'}</td>
                        <td className="text-fp-muted py-3 pr-4">{p.category || '—'}</td>
                        <td className="text-fp-muted py-3 pr-4">{p.unit || 'ea'}</td>
                        <td className="text-fp-text py-3 pr-4">
                          {isMfr && p.is_subscription && Object.keys(termPricesOf(p)).length ? (
                            <div className="text-xs space-y-0.5">
                              <span className="text-blue-400">Subscription</span>
                              {Object.entries(termPricesOf(p)).map(([m, v]) => <div key={m} className="whitespace-nowrap">{termLabel(m)} {fmt(v)}</div>)}
                            </div>
                          ) : fmt(p.msrp)}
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