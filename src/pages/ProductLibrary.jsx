import { useEffect, useState, useRef } from 'react'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import * as XLSX from 'xlsx'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import SpecLinkInput from '../components/SpecLinkInput'
import { parseSpecUrl, safeSpecUrl, specDomain, specLinkError } from '../lib/specSheet'

const CATEGORIES = ['Electrical','Mechanical','Audio/Visual','Security','Networking','Material','Roofing Materials','Insulation','Windows & Doors','Flooring','Painting & Finishing','Plumbing','HVAC','Solar','Hardware','Other']

const pricingAge = (dateStr) => {
  if (!dateStr) return null
  return Math.floor((new Date() - new Date(dateStr)) / (1000 * 60 * 60 * 24))
}

const AgeBadge = ({ days }) => {
  if (days === null) return <span className="text-xs text-fp-muted">No date</span>
  if (days <= 30) return <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">Current</span>
  if (days <= 120) return <span className="text-xs px-2 py-0.5 rounded bg-yellow-500/20 text-yellow-400">{days}d old</span>
  return <span className="text-xs px-2 py-0.5 rounded bg-red-500/20 text-red-400">Stale — RFQ</span>
}

export default function ProductLibrary({ isAdmin, featureProposals = true, featureCRM = false, featurePurchaseOrders = true, featureInvoices = true, featureSla = false, featureMonitoring = false, isSalesManager = false, isPM = false, isTechnician = false }) {
  const { profile, features } = useProfile()
  const { canWrite, isTechnician: isTech } = usePermissions()
  const canEdit = canWrite('productLibrary')
  const featureMsrp = features.msrp
  const featureComplianceFields = features.complianceFields
  const [products, setProducts] = useState([])   // product_library rows
  const [pricing, setPricing] = useState({})      // { product_id: [pricing rows] }
  const [loading, setLoading] = useState(true)
  const [orgId, setOrgId] = useState(null)
  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [filterVendor, setFilterVendor] = useState('')
  const [filterManufacturer, setFilterManufacturer] = useState('')
  const [filterSubCategory, setFilterSubCategory] = useState('')
  const [filterPricing, setFilterPricing] = useState('') // '' | 'with' | 'none' | 'stale'
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null) // { added, updated, vendors }
  const [error, setError] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const [activeTab, setActiveTab] = useState('library') // 'library' | catalog slug
  // Add product form
  const [showAddForm, setShowAddForm] = useState(false)
  const [addForm, setAddForm] = useState({ item_name: '', manufacturer: '', part_number: '', category: '', sub_category: '', unit: 'ea', description: '', msrp: '', lead_time: '', country_of_origin: '', berry_compliance: '', is_component: false, spec_sheet_url: '', vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] })
  const [saving, setSaving] = useState(false)
  // Add vendor price inline
  const [addingPriceFor, setAddingPriceFor] = useState(null) // product_id or `cat_${catalog_product_id}`
  const [priceForm, setPriceForm] = useState({ vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] })
  const [savingPrice, setSavingPrice] = useState(false)
  const [editingProductId, setEditingProductId] = useState(null)
  const [editForm, setEditForm] = useState({})
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [showBulkEditModal, setShowBulkEditModal] = useState(false)
  const [bulkEditForm, setBulkEditForm] = useState({ category: '', sub_category: '', manufacturer: '', unit: '' })
  const [bulkIsComponent, setBulkIsComponent] = useState(null) // null = don't change, true/false = set
  const [showExportModal, setShowExportModal] = useState(false)
  const [exportVendor, setExportVendor] = useState('')
  const [showImportExportMenu, setShowImportExportMenu] = useState(false)
  // Catalogs
  const [enabledCatalogs, setEnabledCatalogs] = useState([]) // [{ slug, label }]
  const [catalogItems, setCatalogItems] = useState([])        // catalog_products rows for active slugs
  const [catalogCopied, setCatalogCopied] = useState({})      // { catalog_product_id: product_library_id }
  const [catalogDiscounts, setCatalogDiscounts] = useState({}) // { slug: pct_number }

  useEffect(() => { if (profile?.org_id) fetchAll() }, [profile?.org_id])

  const fetchAll = async () => {
    setLoading(true)
    if (!profile?.org_id) { setLoading(false); return }
    setOrgId(profile.org_id)

    const { data: prods } = await supabase
      .from('product_library')
      .select('*')
      .eq('org_id', profile.org_id)
      .eq('active', true)
      .order('item_name', { ascending: true })

    const { data: prices } = await supabase
      .from('product_library_pricing')
      .select('*')
      .eq('org_id', profile.org_id)
      .order('your_cost', { ascending: true })

    const priceMap = {}
    ;(prices || []).forEach(p => {
      if (!priceMap[p.product_id]) priceMap[p.product_id] = []
      priceMap[p.product_id].push(p)
    })

    setProducts(prods || [])
    setPricing(priceMap)

    // Track which catalog items have already been copied to this org's library
    const copiedMap = {}
    ;(prods || []).forEach(p => { if (p.catalog_product_id) copiedMap[p.catalog_product_id] = p.id })
    setCatalogCopied(copiedMap)

    // Fetch enabled catalogs for this org
    const { data: orgRow } = await supabase
      .from('organizations')
      .select('enabled_catalogs')
      .eq('id', profile.org_id)
      .single()

    // catalog_discounts column may not exist yet — fetch separately so a missing column doesn't break the rest
    const { data: discountRow } = await supabase
      .from('organizations')
      .select('catalog_discounts')
      .eq('id', profile.org_id)
      .single()
    setCatalogDiscounts(discountRow?.catalog_discounts || {})

    const slugs = orgRow?.enabled_catalogs || []
    if (slugs.length > 0) {
      const { data: catProds } = await supabase
        .from('catalog_products')
        .select('*')
        .in('catalog_slug', slugs)
        .eq('active', true)
        .order('model_name', { ascending: true })

      const uniqueCatalogs = []
      const seen = new Set()
      ;(catProds || []).forEach(r => {
        if (!seen.has(r.catalog_slug)) {
          seen.add(r.catalog_slug)
          uniqueCatalogs.push({ slug: r.catalog_slug, label: r.catalog_label || r.catalog_slug })
        }
      })
      setEnabledCatalogs(uniqueCatalogs)
      setCatalogItems(catProds || [])
    } else {
      setEnabledCatalogs([])
      setCatalogItems([])
    }

    setLoading(false)
  }

  // Copy a catalog item to this org's product_library, then open the pricing form
  const copyAndAddPricing = async (catItem) => {
    const discountPct = parseFloat(catalogDiscounts[catItem.catalog_slug]) || 0
    const autoCost = (discountPct > 0 && catItem.msrp)
      ? parseFloat((catItem.msrp * (1 - discountPct / 100)).toFixed(4)).toString()
      : ''
    // If already copied, just open pricing form for existing product_library row
    if (catalogCopied[catItem.id]) {
      setExpandedId(catalogCopied[catItem.id])
      setAddingPriceFor(catalogCopied[catItem.id])
      setPriceForm({ vendor: catItem.manufacturer || '', your_cost: autoCost, pricing_date: new Date().toISOString().split('T')[0] })
      setActiveTab('library')
      return
    }
    // Copy to product_library
    const { data: newProd, error: insertErr } = await supabase.from('product_library').insert({
      org_id: profile.org_id,
      item_name: catItem.model_name || catItem.part_number,
      manufacturer: catItem.manufacturer || null,
      part_number: catItem.part_number || null,
      category: catItem.category || null,
      unit: catItem.unit || 'ea',
      description: catItem.description || null,
      msrp: catItem.msrp || null,
      catalog_product_id: catItem.id,
      active: true,
    }).select('id').single()

    let prodId = newProd?.id
    if (!prodId && insertErr) {
      // Row already exists (conflict on catalog_product_id + org_id) — find it
      const { data: existing } = await supabase
        .from('product_library')
        .select('id')
        .eq('org_id', profile.org_id)
        .eq('catalog_product_id', catItem.id)
        .single()
      if (existing?.id) {
        // Reactivate if it was deactivated
        await supabase.from('product_library').update({ active: true }).eq('id', existing.id)
        prodId = existing.id
      }
    }

    if (prodId) {
      await fetchAll()
      setExpandedId(prodId)
      setAddingPriceFor(prodId)
      setPriceForm({ vendor: catItem.manufacturer || '', your_cost: autoCost, pricing_date: new Date().toISOString().split('T')[0] })
      setActiveTab('library')
    }
  }

  const saveCatalogDiscount = async (slug, pct) => {
    const updated = { ...catalogDiscounts, [slug]: pct === '' ? undefined : parseFloat(pct) }
    if (pct === '') delete updated[slug]
    setCatalogDiscounts(updated)
    await supabase.from('organizations').update({ catalog_discounts: updated }).eq('id', orgId)
  }

  // ─── Excel import ─────────────────────────────────────────────────────────
  const handleFileUpload = async (e) => {
    const file = e.target.files[0]; if (!file) return
    setUploading(true); setError(null); setUploadResult(null)

    const reader = new FileReader()
    reader.onload = async (evt) => {
      try {
        const workbook = XLSX.read(evt.target.result, { type: 'binary', cellText: false, cellDates: true })
        const sheet = workbook.Sheets[workbook.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false })

        const clean = (val) => String(val || '').replace(/[$, ]/g, '').trim()

// QuickBooks category → ForgePt category mapping
const qbCategoryMap = {
  'network camera': 'Security',
  'dvr': 'Security',
  'access control': 'Security',
  'networking': 'Networking',
  'cabling': 'Material',
  'audio': 'Audio/Visual',
  'music': 'Audio/Visual',
  'digital signage': 'Audio/Visual',
  'wifi': 'Networking',
  'ups power supply battery backup': 'Electrical',
  'storage': 'Material',
  'phones': 'Other',
  'pos': 'Other',
  'maintenance': 'Other',
  'service call': 'Other',
  'camera software licensing': 'Security',
  'computers and accessories': 'Other',
}

const mapCategory = (cat) => {
  if (!cat) return null
  const lower = cat.toLowerCase().trim()
  return qbCategoryMap[lower] || null
}

// QB service types to skip — these are labor/service line items not products
const skipTypes = ['service']
const skipNames = [
  'fuel', 'travel expenses', 'paypal', 'overpayment', 'discount',
  'services', 'telephone number', 'starlink'
]

        // Fetch existing products for this org to check part numbers
        const { data: existingProds } = await supabase
          .from('product_library')
          .select('id, part_number')
          .eq('org_id', orgId)

        const partNumberMap = {} // part_number → product id
        ;(existingProds || []).forEach(p => { if (p.part_number) partNumberMap[p.part_number.toLowerCase()] = p.id })

        let addedProducts = 0, updatedPrices = 0, addedPrices = 0, updatedSpecs = 0, skippedSpecs = 0
        const vendorsImported = new Set()

        for (const r of rows) {
  const itemName = String(r['Item Name'] || r['Product/Service Name'] || r['item_name'] || r['Name'] || r['name'] || r['ShortDescription'] || '').trim()
  const partNumber = String(r['Part #'] || r['Part Number'] || r['part_number'] || r['SKU'] || r['Model or Labor/Fee Name'] || '').trim()
  const vendor = String(r['Vendor'] || r['vendor'] || r['Distributor'] || r['Supplier'] || '').trim()
  const itemType = String(r['Item type'] || r['Type'] || r['ItemType'] || '').trim().toLowerCase()
  const rawCategory = String(r['Category'] || r['category'] || '').trim()
  const category = mapCategory(rawCategory) || rawCategory || null
  const subCategory = String(r['Sub Category'] || r['sub_category'] || r['SubCategory'] || r['Sub-Category'] || '').trim() || null
  const description = String(r['Sales Description'] || r['Purchase Description'] || r['Description'] || r['description'] || r['ShortDescription'] || '').trim() || null
  const manufacturer = String(r['Manufacturer'] || r['manufacturer'] || r['Mfr'] || r['Brand'] || '').trim() || null
  const specRaw = String(r['Spec Sheet URL'] || r['Spec Sheet'] || r['spec_sheet_url'] || '').trim()
  const specParsed = specRaw ? parseSpecUrl(specRaw) : null
  if (specParsed?.error) skippedSpecs++
  const specUrl = specParsed?.url || null

  // Skip non-product rows (QuickBooks services, Portal.io labor/fee rows)
  if (itemType === 'service' || itemType === 'labor' || itemType === 'fee') continue

  // Skip known non-product names
  if (skipNames.some(s => itemName.toLowerCase().includes(s))) continue

  const msrpRaw = clean(r['MSRP'] || r['msrp'] || r['List Price'] || r['List'] || '')
  const msrp = parseFloat(msrpRaw) || null

  const costRaw = clean(r['Your Cost'] || r['Cost'] || r['your_cost'] || r['Unit Cost'] || '')
  const costFromSheet = parseFloat(costRaw) || null
  const cost = costFromSheet || null

  const priceRaw = clean(r['Price'] || r['SellPrice'] || r['your_cost'] || '')
  const price = parseFloat(priceRaw) || null

  const pricingDateRaw = r['Pricing Date'] || r['pricing_date'] || r['Date'] || ''
  const pricingDate = pricingDateRaw ? String(pricingDateRaw).split('T')[0] : new Date().toISOString().split('T')[0]

  if (!itemName && !partNumber) continue

          if (vendor) vendorsImported.add(vendor)

          // 1. Find or create product
          let productId = partNumber ? partNumberMap[partNumber.toLowerCase()] : null

          if (!productId) {
            // Create new product
            const { data: newProd, error: prodErr } = await supabase
  .from('product_library')
  .insert({
    org_id: orgId,
    item_name: itemName || partNumber,
    manufacturer,
    part_number: partNumber || null,
    category,
    sub_category: subCategory,
    unit: String(r['Unit'] || r['unit'] || 'ea').trim().toLowerCase() || 'ea',
    description,
    msrp: price && price > 0 ? price : null,
    ...(specUrl ? { spec_sheet_url: specUrl } : {}),
    active: true,
  })
              .select('id')
              .single()

            if (prodErr) continue
            productId = newProd.id
            if (partNumber) partNumberMap[partNumber.toLowerCase()] = productId
            addedProducts++
          } else if (specUrl) {
            // Existing product: add/replace its spec sheet link from the sheet
            const { error: specErr } = await supabase.from('product_library').update({ spec_sheet_url: specUrl }).eq('id', productId)
            if (!specErr) updatedSpecs++
          }

          // For QB imports with no vendor, still import the product — just skip pricing row
if (!vendor || !productId) continue

// Use cost if available, otherwise use price as fallback
const finalCost = cost && cost > 0 ? cost : (price && price > 0 ? price : null)
if (!finalCost) continue

          // 2. Upsert vendor pricing row
          const { data: existingPrice } = await supabase
            .from('product_library_pricing')
            .select('id')
            .eq('product_id', productId)
            .eq('vendor', vendor)
            .single()

          if (existingPrice) {
            await supabase.from('product_library_pricing')
              .update({ your_cost: finalCost, pricing_date: pricingDate, source: 'excel_import', updated_at: new Date().toISOString() })
              .eq('id', existingPrice.id)
            updatedPrices++
          } else {
            await supabase.from('product_library_pricing')
              .insert({ product_id: productId, org_id: orgId, vendor, your_cost: finalCost, pricing_date: pricingDate, source: 'excel_import' })
            addedPrices++
          }
        }

        setUploadResult({
          products: addedProducts,
          added: addedPrices,
          updated: updatedPrices,
          vendors: [...vendorsImported],
          specsUpdated: updatedSpecs,
          specsSkipped: skippedSpecs,
        })
        fetchAll()
      } catch (err) {
        setError('Import error: ' + err.message)
      }
      setUploading(false)
    }
    reader.readAsBinaryString(file)
    e.target.value = '' // reset input
  }

  // ─── Export library to Excel ──────────────────────────────────────────────
  const vendorList = [...new Set(Object.values(pricing).flat().map(p => p.vendor).filter(Boolean))].sort()

  const exportLibrary = (vendor) => {
    const headers = ['Item Name', 'Manufacturer', 'Part #', 'Category', 'Unit', 'Description', 'Vendor', 'Your Cost', 'Pricing Date']
    const rows = []
    const sorted = [...products].sort((a, b) => (a.manufacturer || '').localeCompare(b.manufacturer || ''))
    sorted.forEach(p => {
      const allPrices = pricing[p.id] || []
      const vendorPrice = vendor ? allPrices.find(pr => pr.vendor === vendor) : null
      rows.push([
        p.item_name,
        p.manufacturer || '',
        p.part_number  || '',
        p.category     || '',
        p.unit         || 'ea',
        p.description  || '',
        vendor || '',
        vendorPrice?.your_cost != null ? vendorPrice.your_cost : '',
        vendorPrice?.pricing_date ? vendorPrice.pricing_date.split('T')[0] : '',
      ])
    })
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    ws['!cols'] = headers.map((_, i) => ({ wch: i === 0 || i === 5 ? 30 : 18 }))
    ws['!freeze'] = { xSplit: 0, ySplit: 1 }
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Product Library')
    const date = new Date().toISOString().split('T')[0]
    const safeName = vendor ? vendor.replace(/[^a-z0-9]/gi, '_') : 'NewVendor'
    XLSX.writeFile(wb, `ForgePt_PricingRequest_${safeName}_${date}.xlsx`)
    setShowExportModal(false)
    setExportVendor('')
  }

  // ─── Template download ────────────────────────────────────────────────────
  const downloadTemplate = () => {
    const headers = ['Item Name', 'Manufacturer', 'Part #', 'Category', 'Unit', 'Description', 'Vendor', 'Your Cost', 'Pricing Date', 'Spec Sheet URL']
    const examples = [
      ['IP Camera 4MP', 'Hikvision', 'DS-2CD2143G2-I', 'Security', 'ea', '4MP outdoor fixed dome', 'Anixter', '47.50', '2026-04-01'],
      ['IP Camera 4MP', 'Hikvision', 'DS-2CD2143G2-I', 'Security', 'ea', '4MP outdoor fixed dome', 'Graybar', '49.00', '2026-04-01'],
      ['CAT6 Cable 1000ft', 'Belden', 'REV-9F6004E', 'Networking', 'roll', '', 'Anixter', '89.00', '2026-04-01'],
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, ...examples])
    ws['!cols'] = headers.map(() => ({ wch: 22 }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Product Library')
    XLSX.writeFile(wb, 'ForgePt_ProductLibrary_Template.xlsx')
  }

  // ─── Add product manually ─────────────────────────────────────────────────
  const handleAddProduct = async () => {
    if (!addForm.item_name) { setError('Item name is required'); return }
    const specErr = specLinkError(addForm.spec_sheet_url)
    if (specErr) { setError('Spec sheet link: ' + specErr); return }
    setSaving(true); setError(null)
    const { vendor: _v, your_cost: _c, pricing_date: _pd, spec_sheet_url: rawSpec, ...productFields } = addForm
    const specUrl = String(rawSpec || '').trim() ? parseSpecUrl(rawSpec).url : null
    const { error: err } = await supabase.from('product_library').insert({
      ...productFields,
      ...(specUrl ? { spec_sheet_url: specUrl } : {}),
      org_id: orgId,
      part_number: addForm.part_number || null,
      sub_category: addForm.sub_category || null,
      msrp: addForm.msrp ? parseFloat(addForm.msrp) : null,
      lead_time: addForm.lead_time || null,
      country_of_origin: addForm.country_of_origin || null,
      berry_compliance: addForm.berry_compliance || null,
      active: true,
    })
    if (err) { setError(err.message); setSaving(false); return }
    const { data: newProd } = await supabase
      .from('product_library')
      .select('id')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single()
    if (newProd?.id && addForm.vendor && addForm.your_cost) {
      await supabase.from('product_library_pricing').insert({
        product_id: newProd.id,
        org_id: orgId,
        vendor: addForm.vendor,
        your_cost: parseFloat(addForm.your_cost),
        pricing_date: addForm.pricing_date || null,
        source: 'manual',
      })
    }
    setAddForm({ item_name: '', manufacturer: '', part_number: '', category: '', sub_category: '', unit: 'ea', description: '', msrp: '', lead_time: '', country_of_origin: '', berry_compliance: '', is_component: false, spec_sheet_url: '', vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] })
    setShowAddForm(false); setSaving(false)
    await fetchAll()
    if (newProd?.id) setExpandedId(newProd.id)
  }

  // ─── Add vendor price ─────────────────────────────────────────────────────
  const handleAddPrice = async (productId) => {
    if (!priceForm.vendor || !priceForm.your_cost) return
    setSavingPrice(true)
    const { data: existing } = await supabase.from('product_library_pricing').select('id').eq('product_id', productId).eq('vendor', priceForm.vendor).single()
    if (existing) {
      await supabase.from('product_library_pricing').update({ your_cost: parseFloat(priceForm.your_cost), pricing_date: priceForm.pricing_date || null, source: 'manual', updated_at: new Date().toISOString() }).eq('id', existing.id)
    } else {
      await supabase.from('product_library_pricing').insert({ product_id: productId, org_id: orgId, vendor: priceForm.vendor, your_cost: parseFloat(priceForm.your_cost), pricing_date: priceForm.pricing_date || null, source: 'manual' })
    }
    setPriceForm({ vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] })
    setAddingPriceFor(null); setSavingPrice(false); fetchAll()
  }

  const handleDeletePrice = async (priceId) => {
    if (!window.confirm('Remove this vendor price?')) return
    await supabase.from('product_library_pricing').delete().eq('id', priceId)
    fetchAll()
  }

  const handleDeleteProduct = async (productId) => {
    if (!window.confirm('Remove this product from the library?')) return
    await supabase.from('product_library').update({ active: false }).eq('id', productId)
    fetchAll()
  }

  const toggleSelect = (id) => setSelectedIds(prev => {
    const next = new Set(prev)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) setSelectedIds(new Set())
    else setSelectedIds(new Set(filtered.map(p => p.id)))
  }

  const handleBulkDelete = async () => {
    if (!window.confirm(`Remove ${selectedIds.size} product${selectedIds.size !== 1 ? 's' : ''} from the library?`)) return
    await Promise.all([...selectedIds].map(id => supabase.from('product_library').update({ active: false }).eq('id', id)))
    setSelectedIds(new Set())
    fetchAll()
  }

  const handleBulkEdit = async () => {
    const updates = Object.fromEntries(Object.entries(bulkEditForm).filter(([, v]) => v.trim() !== ''))
    if (bulkIsComponent !== null) updates.is_component = bulkIsComponent
    if (Object.keys(updates).length === 0) return
    await Promise.all([...selectedIds].map(id => supabase.from('product_library').update(updates).eq('id', id)))
    setSelectedIds(new Set())
    setShowBulkEditModal(false)
    setBulkEditForm({ category: '', sub_category: '', manufacturer: '', unit: '' })
    setBulkIsComponent(null)
    fetchAll()
  }

  // ─── Filters ──────────────────────────────────────────────────────────────
  const allVendors = [...new Set(Object.values(pricing).flat().map(p => p.vendor).filter(Boolean))].sort()
  const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort()
  const allManufacturers = [...new Set(products.map(p => p.manufacturer).filter(Boolean))].sort()
  const allSubCategories = [...new Set(products.map(p => p.sub_category).filter(Boolean))].sort()

  const hasActiveFilters = filterCategory || filterVendor || filterManufacturer || filterSubCategory || filterPricing
  const clearFilters = () => { setFilterCategory(''); setFilterVendor(''); setFilterManufacturer(''); setFilterSubCategory(''); setFilterPricing(''); setSearch('') }

  const filtered = products.filter(p => {
    const q = search.toLowerCase()
    const matchSearch = !q ||
      p.item_name.toLowerCase().includes(q) ||
      (p.part_number || '').toLowerCase().includes(q) ||
      (p.manufacturer || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) ||
      (p.sub_category || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q)
    const matchCategory = !filterCategory || p.category === filterCategory
    const matchVendor = !filterVendor || (pricing[p.id] || []).some(pr => pr.vendor === filterVendor)
    const matchManufacturer = !filterManufacturer || p.manufacturer === filterManufacturer
    const matchSubCategory = !filterSubCategory || p.sub_category === filterSubCategory
    const matchPricing = (() => {
      if (!filterPricing) return true
      const vp = pricing[p.id] || []
      if (filterPricing === 'with') return vp.length > 0
      if (filterPricing === 'none') return vp.length === 0
      if (filterPricing === 'stale') return vp.some(v => pricingAge(v.pricing_date) > 120)
      if (filterPricing === 'current') return vp.some(v => pricingAge(v.pricing_date) <= 30)
      return true
    })()
    return matchSearch && matchCategory && matchVendor && matchManufacturer && matchSubCategory && matchPricing
  })

  const filteredCatalog = activeTab !== 'library'
    ? catalogItems.filter(c => {
        if (c.catalog_slug !== activeTab) return false
        const q = search.toLowerCase()
        return !q ||
          (c.model_name || '').toLowerCase().includes(q) ||
          (c.part_number || '').toLowerCase().includes(q) ||
          (c.manufacturer || '').toLowerCase().includes(q) ||
          (c.category || '').toLowerCase().includes(q)
      })
    : []

  const fmt = (n) => n != null ? `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'
  const inputCls = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} featurePurchaseOrders={featurePurchaseOrders} featureInvoices={featureInvoices} featureSla={featureSla} featureMonitoring={featureMonitoring} isSalesManager={isSalesManager} isPM={isPM} isTechnician={isTechnician} />

      <div className="flex-1 p-6 space-y-6 min-w-0">

        {/* Header */}
        <div className="flex justify-between items-start">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">Product Library</h2>
            <p className="text-fp-muted text-sm mt-0.5">{products.length} products · {Object.values(pricing).flat().length} vendor prices</p>
          </div>
          {canEdit && (
            <div className="flex gap-2 items-center">
              {/* Import/Export dropdown */}
              <div className="relative">
                <button
                  onClick={() => setShowImportExportMenu(p => !p)}
                  className="flex items-center gap-1.5 bg-fp-card border border-fp-border text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors">
                  Import / Export
                  <svg className={`w-3.5 h-3.5 text-fp-muted transition-transform ${showImportExportMenu ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {showImportExportMenu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowImportExportMenu(false)} />
                    <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-52 bg-fp-card border border-fp-border rounded-xl shadow-xl z-20 overflow-hidden">
                      <label className="flex items-center gap-3 px-4 py-3 hover:bg-fp-hover cursor-pointer transition-colors group">
                        <span className="text-fp-brand text-base">↑</span>
                        <div>
                          <p className="text-fp-text text-sm font-medium">{uploading ? 'Importing…' : 'Import Excel'}</p>
                          <p className="text-fp-muted text-xs">Add or update products</p>
                        </div>
                        <input type="file" accept=".xlsx,.xls,.csv" onChange={e => { setShowImportExportMenu(false); handleFileUpload(e) }} className="hidden" disabled={uploading} />
                      </label>
                      <div className="border-t border-fp-border" />
                      {products.length > 0 && (
                        <button onClick={() => { setShowImportExportMenu(false); setExportVendor(''); setShowExportModal(true) }}
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-fp-hover transition-colors text-left">
                          <span className="text-fp-muted text-base">↓</span>
                          <div>
                            <p className="text-fp-text text-sm font-medium">Export for Vendor</p>
                            <p className="text-fp-muted text-xs">Send for pricing requests</p>
                          </div>
                        </button>
                      )}
                      <div className="border-t border-fp-border" />
                      <button onClick={() => { setShowImportExportMenu(false); downloadTemplate() }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-fp-hover transition-colors text-left">
                        <span className="text-fp-muted text-base">⬚</span>
                        <div>
                          <p className="text-fp-text text-sm font-medium">Download Template</p>
                          <p className="text-fp-muted text-xs">Blank import sheet</p>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
              <button onClick={() => { setShowAddForm(p => !p); setError(null) }}
                className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                {showAddForm ? 'Cancel' : '+ Add Product'}
              </button>
            </div>
          )}
        </div>

        {/* Import result */}
        {uploadResult && (
          <div className="bg-green-500/10 border border-green-500/20 rounded-xl px-5 py-4 flex items-center justify-between">
            <div>
              <p className="text-green-400 text-sm font-semibold">Import complete</p>
              <p className="text-green-400/70 text-xs mt-0.5">
                {uploadResult.products} new products · {uploadResult.added} vendor prices added · {uploadResult.updated} updated
                {uploadResult.vendors.length > 0 && ` · Vendors: ${uploadResult.vendors.join(', ')}`}
                {uploadResult.specsUpdated > 0 && ` · ${uploadResult.specsUpdated} spec sheet link${uploadResult.specsUpdated !== 1 ? 's' : ''} updated`}
                {uploadResult.specsSkipped > 0 && ` · ${uploadResult.specsSkipped} spec sheet link${uploadResult.specsSkipped !== 1 ? 's' : ''} skipped (not a safe https link)`}
              </p>
            </div>
            <button onClick={() => setUploadResult(null)} className="text-fp-muted hover:text-fp-text text-lg leading-none">×</button>
          </div>
        )}

        {error && <p className="text-red-400 text-sm">{error}</p>}

        {/* Add product form */}
        {showAddForm && canEdit && (
          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold mb-4">New Product</h3>
            <div className="grid grid-cols-3 gap-4 mb-4">
              <div><label className="text-fp-muted text-xs mb-1 block">Item Name <span className="text-[#C8622A]">*</span></label><input type="text" value={addForm.item_name} onChange={e => setAddForm(p => ({ ...p, item_name: e.target.value }))} className={inputCls} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block">Manufacturer</label><input type="text" value={addForm.manufacturer} onChange={e => setAddForm(p => ({ ...p, manufacturer: e.target.value }))} className={inputCls} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block">Part #</label><input type="text" value={addForm.part_number} onChange={e => setAddForm(p => ({ ...p, part_number: e.target.value }))} className={inputCls} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block">Category</label>
                <select value={addForm.category} onChange={e => setAddForm(p => ({ ...p, category: e.target.value }))} className={inputCls}>
                  <option value="">— Select —</option>
                  {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div><label className="text-fp-muted text-xs mb-1 block">Sub-Category</label><input type="text" placeholder="e.g. Dome Camera, NVR..." value={addForm.sub_category} onChange={e => setAddForm(p => ({ ...p, sub_category: e.target.value }))} className={inputCls} /></div>
              <div><label className="text-fp-muted text-xs mb-1 block">Unit</label>
                <select value={addForm.unit} onChange={e => setAddForm(p => ({ ...p, unit: e.target.value }))} className={inputCls}>
                  {['ea', 'ft', 'lot', 'roll', 'box', 'hr'].map(u => <option key={u}>{u}</option>)}
                </select>
              </div>
              <div><label className="text-fp-muted text-xs mb-1 block">Description</label><input type="text" value={addForm.description} onChange={e => setAddForm(p => ({ ...p, description: e.target.value }))} className={inputCls} /></div>
              <div><label htmlFor="pl-add-spec" className="text-fp-muted text-xs mb-1 block">Spec Sheet Link</label>
                <SpecLinkInput id="pl-add-spec" value={addForm.spec_sheet_url} onChange={v => setAddForm(p => ({ ...p, spec_sheet_url: v }))} />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button type="button" onClick={() => setAddForm(p => ({ ...p, is_component: !p.is_component }))}
                  className={`relative inline-flex items-center w-9 h-5 rounded-full transition-colors ${addForm.is_component ? 'bg-fp-brand' : 'bg-fp-border'}`}>
                  <span className={`inline-block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${addForm.is_component ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </button>
                <label className="text-fp-muted text-xs cursor-pointer" onClick={() => setAddForm(p => ({ ...p, is_component: !p.is_component }))}>
                  Available as component in Designer
                </label>
              </div>
              {featureMsrp && <div><label className="text-fp-muted text-xs mb-1 block">MSRP</label><input type="number" placeholder="0.00" value={addForm.msrp} onChange={e => setAddForm(p => ({ ...p, msrp: e.target.value }))} className={inputCls} /></div>}
              {featureComplianceFields && <div><label className="text-fp-muted text-xs mb-1 block">Lead Time</label><input type="text" placeholder="e.g. 4–6 weeks" value={addForm.lead_time} onChange={e => setAddForm(p => ({ ...p, lead_time: e.target.value }))} className={inputCls} /></div>}
              {featureComplianceFields && <div><label className="text-fp-muted text-xs mb-1 block">COO</label><input type="text" placeholder="e.g. USA" value={addForm.country_of_origin} onChange={e => setAddForm(p => ({ ...p, country_of_origin: e.target.value }))} className={inputCls} /></div>}
              {featureComplianceFields && <div><label className="text-fp-muted text-xs mb-1 block">Berry Amendment</label><input type="text" placeholder="e.g. Compliant" value={addForm.berry_compliance} onChange={e => setAddForm(p => ({ ...p, berry_compliance: e.target.value }))} className={inputCls} /></div>}
            </div>
            <div className="border-t border-fp-border pt-4 mt-2">
              <p className="text-fp-text text-sm font-semibold mb-3">Vendor Pricing <span className="text-fp-muted font-normal">(optional)</span></p>
              <div className="grid grid-cols-3 gap-4">
                <div><label className="text-fp-muted text-xs mb-1 block">Vendor</label><input type="text" placeholder="e.g. Anixter" value={addForm.vendor} onChange={e => setAddForm(p => ({ ...p, vendor: e.target.value }))} className={inputCls} /></div>
                <div><label className="text-fp-muted text-xs mb-1 block">Your Cost</label><input type="number" placeholder="0.00" value={addForm.your_cost} onChange={e => setAddForm(p => ({ ...p, your_cost: e.target.value }))} className={inputCls} /></div>
                <div><label className="text-fp-muted text-xs mb-1 block">Pricing Date</label><input type="date" value={addForm.pricing_date} onChange={e => setAddForm(p => ({ ...p, pricing_date: e.target.value }))} className={inputCls} /></div>
              </div>
            </div>
            <button onClick={handleAddProduct} disabled={saving || !addForm.item_name}
              className="bg-fp-brand text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Product'}
            </button>
          </div>
        )}

        {/* Tabs: My Library + enabled catalogs */}
        {enabledCatalogs.length > 0 && (
          <div className="flex gap-1 bg-fp-card rounded-xl p-1 w-fit">
            <button onClick={() => setActiveTab('library')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${activeTab === 'library' ? 'bg-fp-brand text-white' : 'text-fp-muted hover:text-fp-text'}`}>
              My Library
            </button>
            {enabledCatalogs.map(cat => (
              <button key={cat.slug} onClick={() => setActiveTab(cat.slug)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${activeTab === cat.slug ? 'bg-fp-brand text-white' : 'text-fp-muted hover:text-fp-text'}`}>
                {cat.label}
              </button>
            ))}
          </div>
        )}

        {/* Search + filters */}
        <div className="bg-fp-card rounded-xl p-4 space-y-3">
          {/* Search row */}
          <div className="flex gap-3">
            <input type="text" placeholder="Search by name, part #, manufacturer, description..." value={search} onChange={e => setSearch(e.target.value)}
              className="flex-1 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]" />
            {hasActiveFilters && (
              <button onClick={clearFilters} className="text-fp-muted hover:text-fp-text text-sm px-3 py-2 rounded-lg border border-fp-border hover:border-fp-brand/50 transition-colors whitespace-nowrap">
                Clear filters
              </button>
            )}
          </div>

          {/* Filter row (library tab only) */}
          {activeTab === 'library' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Category</label>
                <select value={filterCategory} onChange={e => setFilterCategory(e.target.value)}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                  <option value="">All Categories</option>
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Manufacturer</label>
                <select value={filterManufacturer} onChange={e => setFilterManufacturer(e.target.value)}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                  <option value="">All Manufacturers</option>
                  {allManufacturers.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Vendor</label>
                <select value={filterVendor} onChange={e => setFilterVendor(e.target.value)}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                  <option value="">All Vendors</option>
                  {allVendors.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              {allSubCategories.length > 0 && (
                <div>
                  <label className="text-fp-muted text-xs mb-1 block">Sub-Category</label>
                  <select value={filterSubCategory} onChange={e => setFilterSubCategory(e.target.value)}
                    className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                    <option value="">All Sub-Categories</option>
                    {allSubCategories.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="text-fp-muted text-xs mb-1 block">Pricing Status</label>
                <select value={filterPricing} onChange={e => setFilterPricing(e.target.value)}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                  <option value="">Any</option>
                  <option value="with">Has Pricing</option>
                  <option value="none">No Pricing</option>
                  <option value="current">Current (&lt;30d)</option>
                  <option value="stale">Stale (120d+)</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Pricing freshness legend (library tab only, hidden for techs) */}
        {activeTab === 'library' && !isTech && (
          <div className="flex items-center gap-4 text-xs text-fp-muted">
            <span className="font-semibold">Pricing age:</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-400 inline-block" /> &lt; 30 days — Current</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" /> 30–120 days — Aging</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> 120+ days — Stale (RFQ when added to BOM)</span>
          </div>
        )}

        {/* Catalog product list */}
        {activeTab !== 'library' && (
          <div className="bg-fp-card rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between mb-4 gap-3">
              <div>
                <h3 className="text-fp-text font-bold">
                  {enabledCatalogs.find(c => c.slug === activeTab)?.label || activeTab}
                  <span className="text-fp-muted font-normal text-sm ml-2">({filteredCatalog.length.toLocaleString()} products)</span>
                </h3>
                <p className="text-fp-muted text-xs mt-0.5">MSRP pricing only. Click "+ Add Pricing" to copy to your library with your cost auto-filled.</p>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2 shrink-0">
                  <label className="text-fp-muted text-xs whitespace-nowrap">My discount</label>
                  <input
                    type="number" min="0" max="99" step="0.1"
                    placeholder="0"
                    value={catalogDiscounts[activeTab] ?? ''}
                    onChange={e => saveCatalogDiscount(activeTab, e.target.value)}
                    className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand text-right"
                  />
                  <span className="text-fp-muted text-xs whitespace-nowrap">% off MSRP</span>
                </div>
              )}
            </div>
            {filteredCatalog.length === 0 ? (
              <p className="text-fp-muted text-sm py-8 text-center">{search ? 'No matching products.' : 'No products in this catalog.'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-fp-border">
                      {['Part #', 'Model / Description', 'Category', 'MSRP', catalogDiscounts[activeTab] ? 'Your Cost' : '', ''].filter(h => h !== '').map((h, i) => (
                        <th key={i} className="text-fp-muted text-left py-2 pr-4 font-normal text-xs whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCatalog.map(item => {
                      const inLibrary = !!catalogCopied[item.id]
                      return (
                        <tr key={item.id} className="border-b border-fp-border/30 hover:bg-fp-inset/50">
                          <td className="py-2 pr-4 font-mono text-fp-muted text-xs break-all max-w-[120px]">{item.part_number || '—'}</td>
                          <td className="py-2 pr-4">
                            <p className="text-fp-text text-sm font-medium">{item.model_name || item.part_number}</p>
                            {item.description && <p className="text-fp-muted text-xs mt-0.5 truncate max-w-xs">{item.description}</p>}
                          </td>
                          <td className="py-2 pr-4 text-fp-muted text-xs whitespace-nowrap">{item.category || '—'}</td>
                          <td className="py-2 pr-4 text-fp-text font-semibold whitespace-nowrap">{fmt(item.msrp)}</td>
                          {catalogDiscounts[activeTab] && (
                            <td className="py-2 pr-4 text-green-400 font-semibold whitespace-nowrap text-sm">
                              {item.msrp ? fmt(item.msrp * (1 - (parseFloat(catalogDiscounts[activeTab]) || 0) / 100)) : '—'}
                            </td>
                          )}
                          <td className="py-2">
                            <button onClick={() => copyAndAddPricing(item)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${inLibrary ? 'bg-green-500/10 text-green-400 hover:bg-green-500/20' : 'bg-[#C8622A]/10 text-[#C8622A] hover:bg-[#C8622A]/20'}`}>
                              {inLibrary ? '✓ In Library' : '+ Add Pricing'}
                            </button>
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

        {/* Product list (library tab) */}
        {activeTab === 'library' && <div className="bg-fp-card rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              {canEdit && (
                <input type="checkbox"
                  checked={filtered.length > 0 && selectedIds.size === filtered.length}
                  onChange={toggleSelectAll}
                  className="w-4 h-4 accent-fp-brand cursor-pointer"
                  title="Select all"
                />
              )}
              <h3 className="text-fp-text font-bold">All Products ({filtered.length})</h3>
            </div>
            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-fp-muted text-sm">{selectedIds.size} selected</span>
                <button onClick={() => { setShowBulkEditModal(true); setBulkEditForm({ category: '', sub_category: '', manufacturer: '', unit: '' }) }}
                  className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-fp-hover transition-colors border border-fp-border">
                  Edit Selected
                </button>
                <button onClick={handleBulkDelete}
                  className="bg-red-500/10 text-red-400 hover:bg-red-500/20 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border border-red-500/20">
                  Delete Selected
                </button>
                <button onClick={() => setSelectedIds(new Set())}
                  className="text-fp-muted hover:text-fp-text text-xs transition-colors">
                  ✕ Clear
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex gap-4 animate-pulse">
                  <div className="h-4 bg-fp-inset rounded w-1/3" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                  <div className="h-4 bg-fp-inset rounded w-1/6" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-fp-muted mb-2">No products yet.</p>
              <p className="text-fp-muted text-sm">Upload an Excel price sheet using the template, or add products manually.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {filtered.map(p => {
                const vendorPrices = pricing[p.id] || []
                const isOpen = expandedId === p.id
                const bestCost = vendorPrices.length > 0 ? Math.min(...vendorPrices.map(v => v.your_cost || Infinity)) : null

                return (
                  <div key={p.id} className="bg-fp-inset rounded-xl overflow-hidden border border-fp-border">
                    {/* Product row */}
                    <div
                      className="flex items-center justify-between px-4 py-3 hover:bg-fp-inset transition-colors"
                      onClick={() => setExpandedId(isOpen ? null : p.id)}
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        {canEdit && (
                          <input type="checkbox"
                            checked={selectedIds.has(p.id)}
                            onChange={e => { e.stopPropagation(); toggleSelect(p.id) }}
                            onClick={e => e.stopPropagation()}
                            className="w-4 h-4 accent-fp-brand cursor-pointer shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-fp-text text-sm font-semibold truncate">{p.item_name}</p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {p.manufacturer && <span className="text-fp-muted text-xs">{p.manufacturer}</span>}
                            {p.part_number && <span className="text-fp-muted text-xs font-mono bg-fp-card px-1.5 py-0.5 rounded">{p.part_number}</span>}
                            {p.category && <span className="text-fp-muted text-xs">{p.category}</span>}
                            {p.sub_category && <span className="text-fp-muted text-xs bg-fp-card px-1.5 py-0.5 rounded">{p.sub_category}</span>}
                            {p.unit !== 'ea' && <span className="text-fp-muted text-xs">/ {p.unit}</span>}
                            {p.is_component && <span className="text-xs px-1.5 py-0.5 rounded bg-fp-brand/15 text-fp-brand font-medium">Component</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        {!isTech && (vendorPrices.length > 0 ? (
                          <div className="text-right">
                            <p className="text-[#C8622A] text-sm font-semibold">{fmt(bestCost)}</p>
                            <p className="text-fp-muted text-xs">best of {vendorPrices.length} vendor{vendorPrices.length !== 1 ? 's' : ''}</p>
                          </div>
                        ) : (
                          <span className="text-fp-muted text-xs">No pricing</span>
                        ))}
                        {canEdit && (
                          <button
                            onClick={e => { e.stopPropagation(); handleDeleteProduct(p.id) }}
                            title="Delete product"
                            className="text-fp-muted hover:text-red-400 text-xs transition-colors px-1"
                          >✕</button>
                        )}
                        <span className="text-fp-muted text-lg leading-none">{isOpen ? '−' : '+'}</span>
                      </div>
                    </div>

                    {/* Expanded: vendor pricing rows */}
                    {isOpen && (
  <div className="border-t border-fp-border px-4 py-4 space-y-3">
    {editingProductId === p.id ? (
      <div className="bg-fp-card rounded-lg p-4 space-y-3 mb-3">
        <p className="text-fp-text text-xs font-semibold">Edit Product</p>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="text-fp-muted text-xs mb-1 block">Item Name</label>
            <input type="text" value={editForm.item_name || ''} onChange={e => setEditForm(p => ({ ...p, item_name: e.target.value }))} className={inputCls} />
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Manufacturer</label>
            <input type="text" value={editForm.manufacturer || ''} onChange={e => setEditForm(p => ({ ...p, manufacturer: e.target.value }))} className={inputCls} />
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Part #</label>
            <input type="text" value={editForm.part_number || ''} onChange={e => setEditForm(p => ({ ...p, part_number: e.target.value }))} className={inputCls} />
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Category</label>
            <select value={editForm.category || ''} onChange={e => setEditForm(p => ({ ...p, category: e.target.value }))} className={inputCls}>
              <option value="">— Select —</option>
              {CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Sub-Category</label>
            <input type="text" placeholder="e.g. Dome Camera, NVR..." value={editForm.sub_category || ''} onChange={e => setEditForm(p => ({ ...p, sub_category: e.target.value }))} className={inputCls} />
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Unit</label>
            <select value={editForm.unit || 'ea'} onChange={e => setEditForm(p => ({ ...p, unit: e.target.value }))} className={inputCls}>
              {['ea', 'ft', 'lot', 'roll', 'box', 'hr'].map(u => <option key={u}>{u}</option>)}
            </select>
          </div>
          <div><label className="text-fp-muted text-xs mb-1 block">Description</label>
            <input type="text" value={editForm.description || ''} onChange={e => setEditForm(p => ({ ...p, description: e.target.value }))} className={inputCls} />
          </div>
          <div><label htmlFor={`pl-edit-spec-${p.id}`} className="text-fp-muted text-xs mb-1 block">Spec Sheet Link</label>
            <SpecLinkInput id={`pl-edit-spec-${p.id}`} value={editForm.spec_sheet_url} onChange={v => setEditForm(f => ({ ...f, spec_sheet_url: v }))} />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button type="button" onClick={() => setEditForm(p => ({ ...p, is_component: !p.is_component }))}
              className={`relative inline-flex items-center w-9 h-5 rounded-full transition-colors ${editForm.is_component ? 'bg-fp-brand' : 'bg-fp-border'}`}>
              <span className={`inline-block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${editForm.is_component ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </button>
            <label className="text-fp-muted text-xs cursor-pointer" onClick={() => setEditForm(p => ({ ...p, is_component: !p.is_component }))}>
              Available as component in Designer
            </label>
          </div>
          {featureMsrp && (
            <div><label className="text-fp-muted text-xs mb-1 block">MSRP</label>
              <input type="number" placeholder="0.00" value={editForm.msrp || ''} onChange={e => setEditForm(p => ({ ...p, msrp: e.target.value }))} className={inputCls} />
            </div>
          )}
          {featureComplianceFields && (
            <div><label className="text-fp-muted text-xs mb-1 block">Lead Time</label>
              <input type="text" placeholder="e.g. 4–6 weeks" value={editForm.lead_time || ''} onChange={e => setEditForm(p => ({ ...p, lead_time: e.target.value }))} className={inputCls} />
            </div>
          )}
          {featureComplianceFields && (
            <div><label className="text-fp-muted text-xs mb-1 block">COO</label>
              <input type="text" placeholder="e.g. USA" value={editForm.country_of_origin || ''} onChange={e => setEditForm(p => ({ ...p, country_of_origin: e.target.value }))} className={inputCls} />
            </div>
          )}
          {featureComplianceFields && (
            <div><label className="text-fp-muted text-xs mb-1 block">Berry Amendment</label>
              <input type="text" placeholder="e.g. Compliant" value={editForm.berry_compliance || ''} onChange={e => setEditForm(p => ({ ...p, berry_compliance: e.target.value }))} className={inputCls} />
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button onClick={() => setEditingProductId(null)} className="text-fp-muted hover:text-fp-text text-xs transition-colors">Cancel</button>
          <button onClick={async () => {
            const specErr = specLinkError(editForm.spec_sheet_url)
            if (specErr) { setError('Spec sheet link: ' + specErr); return }
            const specUrl = String(editForm.spec_sheet_url || '').trim() ? parseSpecUrl(editForm.spec_sheet_url).url : null
            const { error: updErr } = await supabase.from('product_library').update({
              // Only send the column when there's a link or it already exists (so a missing column can't break saves)
              ...(specUrl || 'spec_sheet_url' in p ? { spec_sheet_url: specUrl } : {}),
              item_name: editForm.item_name,
              manufacturer: editForm.manufacturer || null,
              part_number: editForm.part_number || null,
              category: editForm.category || null,
              sub_category: editForm.sub_category || null,
              unit: editForm.unit || 'ea',
              description: editForm.description || null,
              msrp: editForm.msrp ? parseFloat(editForm.msrp) : null,
              lead_time: editForm.lead_time || null,
              country_of_origin: editForm.country_of_origin || null,
              berry_compliance: editForm.berry_compliance || null,
              is_component: editForm.is_component || false,
            }).eq('id', p.id)
            if (updErr) { setError(updErr.message); return }
            setEditingProductId(null)
            fetchAll()
          }} className="bg-fp-brand text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] transition-colors">
            Save Changes
          </button>
        </div>
      </div>
    ) : (
      <div className="flex items-start justify-between mb-2">
        <div>
          {p.description && <p className="text-fp-muted text-xs italic mb-1">{p.description}</p>}
          {safeSpecUrl(p.spec_sheet_url) && (
            <a href={safeSpecUrl(p.spec_sheet_url)} target="_blank" rel="noopener noreferrer" title={specDomain(p.spec_sheet_url)}
              className="inline-block text-blue-500 hover:underline text-xs mb-1">Spec sheet ↗</a>
          )}
          {featureComplianceFields && (p.lead_time || p.country_of_origin || p.berry_compliance) && (
            <div className="flex items-center gap-3 mt-1 flex-wrap">
              {p.lead_time && <span className="text-fp-muted text-xs">Lead: <span className="text-fp-text">{p.lead_time}</span></span>}
              {p.country_of_origin && <span className="text-fp-muted text-xs">COO: <span className="text-fp-text">{p.country_of_origin}</span></span>}
              {p.berry_compliance && <span className="text-fp-muted text-xs">Berry: <span className="text-fp-text">{p.berry_compliance}</span></span>}
            </div>
          )}
        </div>
        {canEdit && (
          <button onClick={() => { setEditingProductId(p.id); setEditForm({ item_name: p.item_name, manufacturer: p.manufacturer, part_number: p.part_number, category: p.category, sub_category: p.sub_category || '', unit: p.unit, description: p.description, msrp: p.msrp ?? '', lead_time: p.lead_time || '', country_of_origin: p.country_of_origin || '', berry_compliance: p.berry_compliance || '', is_component: p.is_component || false, spec_sheet_url: p.spec_sheet_url || '' }) }}
            className="text-fp-muted hover:text-fp-text text-xs transition-colors">✎ Edit</button>
        )}
      </div>
    )}

                        {/* Vendor price table — hidden for techs */}
                        {!isTech && vendorPrices.length > 0 && (
                          <table className="w-full text-sm mb-3">
                            <thead>
                              <tr className="border-b border-fp-border">
                                {['Vendor', 'Your Cost', 'Pricing Date', 'Age', 'Source', ''].map(h => (
                                  <th key={h} className="text-fp-muted text-left py-1.5 pr-4 font-normal text-xs">{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {vendorPrices.map(vp => {
                                const days = pricingAge(vp.pricing_date)
                                const isBest = vp.your_cost === bestCost
                                return (
                                  <tr key={vp.id} className="border-b border-fp-border/30">
                                    <td className="py-2 pr-4">
                                      <div className="flex items-center gap-2">
                                        <span className="text-fp-text text-sm">{vp.vendor}</span>
                                        {isBest && vendorPrices.length > 1 && <span className="text-xs px-1.5 py-0.5 rounded bg-[#C8622A]/20 text-[#C8622A] font-semibold">Best</span>}
                                      </div>
                                    </td>
                                    <td className="py-2 pr-4 text-[#C8622A] font-semibold">{fmt(vp.your_cost)}</td>
                                    <td className="py-2 pr-4 text-fp-muted text-xs">{vp.pricing_date ? new Date(vp.pricing_date).toLocaleDateString() : '—'}</td>
                                    <td className="py-2 pr-4"><AgeBadge days={days} /></td>
                                    <td className="py-2 pr-4">
                                      <span className="text-fp-muted text-xs capitalize">{(vp.source || 'manual').replace('_', ' ')}</span>
                                    </td>
                                    <td className="py-2">
                                      <button onClick={() => handleDeletePrice(vp.id)} className="text-fp-muted hover:text-red-400 text-xs transition-colors">✕</button>
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        )}

                        {/* Add vendor price — hidden for techs */}
                        {!isTech && addingPriceFor === p.id ? (
                          <div className="bg-fp-card rounded-lg p-4 space-y-3">
                            <p className="text-fp-text text-xs font-semibold">Add Vendor Price</p>
                            <div className="grid grid-cols-3 gap-3">
                              <div><label className="text-fp-muted text-xs mb-1 block">Vendor <span className="text-[#C8622A]">*</span></label><input type="text" value={priceForm.vendor} onChange={e => setPriceForm(p => ({ ...p, vendor: e.target.value }))} placeholder="e.g. Anixter" className={inputCls} /></div>
                              <div><label className="text-fp-muted text-xs mb-1 block">Your Cost <span className="text-[#C8622A]">*</span></label><input type="number" value={priceForm.your_cost} onChange={e => setPriceForm(p => ({ ...p, your_cost: e.target.value }))} placeholder="0.00" className={inputCls} /></div>
                              <div><label className="text-fp-muted text-xs mb-1 block">Pricing Date</label><input type="date" value={priceForm.pricing_date} onChange={e => setPriceForm(p => ({ ...p, pricing_date: e.target.value }))} className={inputCls} /></div>
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => { setAddingPriceFor(null); setPriceForm({ vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] }) }} className="text-fp-muted hover:text-fp-text text-xs transition-colors">Cancel</button>
                              <button onClick={() => handleAddPrice(p.id)} disabled={savingPrice || !priceForm.vendor || !priceForm.your_cost}
                                className="bg-fp-brand text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                                {savingPrice ? 'Saving...' : 'Add Price'}
                              </button>
                            </div>
                          </div>
                        ) : (!isTech && (
                          <button onClick={() => { setAddingPriceFor(p.id); setPriceForm({ vendor: '', your_cost: '', pricing_date: new Date().toISOString().split('T')[0] }) }}
                            className="text-[#C8622A] hover:text-fp-text text-xs transition-colors">+ Add vendor price</button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>}
      </div>

      {/* Bulk Edit Modal */}
      {showBulkEditModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-fp-card rounded-2xl p-6 w-full max-w-sm">
            <h3 className="text-fp-text font-bold text-lg mb-1">Edit {selectedIds.size} Product{selectedIds.size !== 1 ? 's' : ''}</h3>
            <p className="text-fp-muted text-sm mb-5">Leave a field blank to keep existing values unchanged.</p>
            <div className="space-y-3">
              {[
                ['category', 'Category'],
                ['sub_category', 'Sub-Category'],
                ['manufacturer', 'Manufacturer'],
                ['unit', 'Unit'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="text-fp-muted text-xs mb-1 block">{label}</label>
                  <input
                    value={bulkEditForm[field]}
                    onChange={e => setBulkEditForm(prev => ({ ...prev, [field]: e.target.value }))}
                    placeholder={`Leave blank to skip`}
                    className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                  />
                </div>
              ))}
              <div className="pt-1">
                <label className="text-fp-muted text-xs mb-2 block">Allow as Component</label>
                <div className="flex gap-2">
                  {[{ label: 'Don\'t change', val: null }, { label: 'Enable', val: true }, { label: 'Disable', val: false }].map(opt => (
                    <button key={String(opt.val)} type="button"
                      onClick={() => setBulkIsComponent(opt.val)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium border transition-colors ${bulkIsComponent === opt.val ? 'border-fp-brand bg-fp-brand/10 text-fp-brand' : 'border-fp-border bg-fp-inset text-fp-muted hover:text-fp-text'}`}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowBulkEditModal(false)}
                className="flex-1 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">
                Cancel
              </button>
              <button onClick={handleBulkEdit}
                className="flex-1 bg-fp-brand text-white py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Vendor Picker Modal */}
      {showExportModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-fp-card border border-fp-border rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h3 className="text-fp-text font-bold text-lg mb-1">Export for Vendor</h3>
            <p className="text-fp-muted text-sm mb-5">Each vendor only sees their own pricing — no competitor costs included.</p>

            <div className="space-y-3">
              {vendorList.length > 0 && (
                <div>
                  <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Existing Vendors</p>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {vendorList.map(v => (
                      <button key={v} onClick={() => exportLibrary(v)}
                        className="w-full text-left px-4 py-2.5 bg-fp-inset hover:bg-fp-hover rounded-lg text-fp-text text-sm transition-colors flex items-center justify-between group">
                        <span>{v}</span>
                        <span className="text-fp-muted text-xs group-hover:text-fp-brand transition-colors">
                          {Object.values(pricing).flat().filter(p => p.vendor === v).length} prices
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className={vendorList.length > 0 ? 'pt-3 border-t border-fp-border' : ''}>
                <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">New Vendor</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={exportVendor}
                    onChange={e => setExportVendor(e.target.value)}
                    placeholder="Vendor name"
                    className="flex-1 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                  />
                  <button onClick={() => exportLibrary(exportVendor || null)}
                    disabled={!exportVendor.trim()}
                    className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-40">
                    Export
                  </button>
                </div>
                <p className="text-fp-muted text-xs mt-1.5">Exports all products with blank pricing for them to fill in.</p>
              </div>
            </div>

            <button onClick={() => setShowExportModal(false)}
              className="mt-5 w-full py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}