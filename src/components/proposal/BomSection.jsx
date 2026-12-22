import { useState, useRef, useEffect } from 'react'
import { lineDiscount, termLabel } from '../../lib/pricingTiers'
import { SpecPart, SpecIcon, SpecTag } from './SpecSheetLink'
import { useSpecSheets } from '../../hooks/useSpecSheets'

export default function BomSection({
  proposalId,
  proposal,
  orgType,
  features,
  lineItems,
  sections,
  rfqRequests,
  renewalDates,
  categories,
  vendors,
  saving,
  editingBOM,
  editLines, setEditLines,
  editSections, setEditSections,
  laborItems, setLaborItems,
  bulkSelectedLines, setBulkSelectedLines,
  bulkField, setBulkField,
  bulkValue, setBulkValue,
  librarySearch, setLibrarySearch,
  showLibrarySearch, setShowLibrarySearch,
  libraryLoading,
  libraryResults, setLibraryResults,
  librarySelectedVendor, setLibrarySelectedVendor,
  librarySelectedItems, setLibrarySelectedItems,
  selectedForPO, setSelectedForPO,
  onStartEditing,
  onCancelEditing,
  onSaveBOM,
  onAddLibraryItems,
  onSearchLibrary,
  onToggleRecurring,
  onSaveRenewalDate,
  onOpenRFQModal,
  onAddSection,
  onUpdateSection,
  onDeleteSection,
  onUpdateEditLine,
  onApplyBulkEdit,
  onUpdateLabor,
  onUpdateSectionLabor,
  onUpdateSectionFields,
  onAddSectionLaborLine,
  onRemoveSectionLaborLine,
  onExcelUpload,
  onExportBom,
  onOpenCatalogSearch,
  onOpenOrderModal,
  onOpenPOModal,
  onOpenAIBOMModal,
  onOpenProductWizard,
  onOpenDrawingModal,
  onOpenSpecModal,
  onOpenSaveTemplateModal,
  onLoadTemplate,
  onMoveLineToSection,
  onDeleteRFQ,
  fmt,
  featureMsrp = false,
  offersLabor = true,  // manufacturers can switch labor off in Settings
  featureComplianceFields = false,
  canEdit = true,
  laborRates = [],
  defaultMarkup = 35,
  onSaveLinePrice,
  onSaveLaborPrice,
  onAddToLibrary,
  proposalLocations = [],
  onAddProposalLocation,
  onUpdateProposalLocation,
  onDeleteProposalLocation,
  onDuplicateSection,
  onCopyLocation,
  updateShipping,
}) {
  const [shippingOpen, setShippingOpen] = useState(false)
  // Spec sheet links for every part number on screen (saved items, lines being edited, search results)
  const specFor = useSpecSheets(proposal?.org_id, [
    ...(lineItems || []).map(l => l.part_number_sku),
    ...(editingBOM ? (editLines || []).map(l => l.part_number_sku) : []),
    ...(libraryResults || []).map(p => p.part_number),
  ])
  const [shippingFields, setShippingFields] = useState({ description: 'Shipping & Handling', cost: '', markup: String(defaultMarkup || 35), price: '' })

  useEffect(() => {
    const hasSaved = proposal?.shipping_fee != null || proposal?.shipping_description != null
    if (hasSaved) {
      setShippingOpen(true)
      const cost = parseFloat(proposal?.shipping_your_cost) || 0
      const price = parseFloat(proposal?.shipping_fee) || 0
      const markup = cost > 0 && price > 0 ? ((price / cost - 1) * 100).toFixed(1) : String(defaultMarkup || 35)
      setShippingFields({
        description: proposal?.shipping_description || 'Shipping & Handling',
        cost: cost > 0 ? String(cost) : '',
        markup,
        price: price > 0 ? String(price) : '',
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal?.shipping_fee, proposal?.shipping_your_cost, proposal?.shipping_description])
  const [aiOpen, setAiOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [markupMode, setMarkupMode] = useState('markup') // 'markup' | 'gpm'
  const [gpmDraft, setGpmDraft] = useState({}) // { rowIndex: string } — in-progress GPM text before blur
  const [laborGpmDraft, setLaborGpmDraft] = useState({}) // keyed by 'm_${idx}' or 's_${sectionId}_${idx}'
  const [colMenuOpen, setColMenuOpen] = useState(false)
  const [editingPrice, setEditingPrice] = useState(null) // { type: 'bom'|'labor', id: itemId|index, value: string }
  const [dragRowIdx, setDragRowIdx] = useState(null)
  const [dragOverRowIdx, setDragOverRowIdx] = useState(null)
  const aiRef = useRef(null)
  const moreRef = useRef(null)
  const colMenuRef = useRef(null)

  // Manufacturers sell off MSRP at a partner tier: lines show MSRP, discount and dealer price — no cost/markup/vendor
  const isMfr = orgType === 'manufacturer'
  const termBadge = (item) => isMfr && item.term_months
    ? <span className="text-blue-400 text-xs whitespace-nowrap" title="Prepaid term — auto-renews for the same term">{termLabel(item.term_months)} term</span>
    : null
  const COL_DEFS = isMfr ? [
    { key: 'mfr',        label: 'Manufacturer' },
    { key: 'part_number', label: 'Part #' },
    { key: 'category',   label: 'Category' },
    { key: 'msrp',       label: 'MSRP' },
    { key: 'discount',   label: 'Discount' },
    { key: 'unit_price', label: 'Dealer Price' },
    { key: 'total',      label: 'Total' },
  ] : [
    { key: 'mfr',        label: 'Manufacturer' },
    { key: 'part_number', label: 'Part #' },
    { key: 'category',   label: 'Category' },
    { key: 'vendor',     label: 'Vendor' },
    { key: 'your_cost',  label: 'Your Cost' },
    { key: 'unit_price', label: 'Unit Price' },
    { key: 'msrp',       label: 'MSRP' },
    { key: 'total',      label: 'Total' },
  ]
  const DEFAULT_COLS = { mfr: true, part_number: true, category: true, vendor: true, your_cost: false, unit_price: true, msrp: false, total: true }

  const loadCols = () => {
    try {
      const perProposal = proposalId ? localStorage.getItem(`bom_cols_${proposalId}`) : null
      if (perProposal) return { ...DEFAULT_COLS, ...JSON.parse(perProposal) }
      const defaults = localStorage.getItem('bom_cols_default')
      if (defaults) return { ...DEFAULT_COLS, ...JSON.parse(defaults) }
    } catch {}
    return DEFAULT_COLS
  }
  const [visibleCols, setVisibleCols] = useState(loadCols)

  const toggleCol = (key) => {
    setVisibleCols(prev => {
      // Manufacturers keep their own MSRP/discount visibility (shown by default)
      const k = isMfr && (key === 'msrp' || key === 'discount') ? `mfr_${key}` : key
      const next = { ...prev, [k]: !col(key) }
      if (proposalId) localStorage.setItem(`bom_cols_${proposalId}`, JSON.stringify(next))
      return next
    })
  }

  const saveAsDefault = () => {
    localStorage.setItem('bom_cols_default', JSON.stringify(visibleCols))
    if (proposalId) localStorage.setItem(`bom_cols_${proposalId}`, JSON.stringify(visibleCols))
    setColMenuOpen(false)
  }

  const col = (key) => {
    if (isMfr) {
      if (key === 'your_cost' || key === 'vendor') return false
      if (key === 'msrp' || key === 'discount') return visibleCols[`mfr_${key}`] !== false
    }
    return visibleCols[key] !== false
  }
  const fmtDisc = (item) => { const d = lineDiscount(item); return d == null ? '—' : `${d}%` }

  useEffect(() => {
    const handler = (e) => {
      if (aiRef.current && !aiRef.current.contains(e.target)) setAiOpen(false)
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false)
      if (colMenuRef.current && !colMenuRef.current.contains(e.target)) setColMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div className="bg-fp-card rounded-xl p-6">
      {canEdit && <div className="mb-4 relative">
        <input
          type="text"
          placeholder={orgType === 'manufacturer' ? '🔍 Search catalog...' : '🔍 Search product library...'}
          value={librarySearch}
          onChange={e => { setShowLibrarySearch(true); onSearchLibrary(e.target.value) }}
          onFocus={() => setShowLibrarySearch(true)}
          className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]"
        />
        {librarySearch && (
          <button onClick={() => { setLibrarySearch(''); setLibraryResults([]); setShowLibrarySearch(false) }}
            className="absolute right-3 top-2.5 text-fp-muted hover:text-fp-text text-lg leading-none">×</button>
        )}
        {showLibrarySearch && (libraryLoading || libraryResults.length > 0) && (
          <div className="absolute top-full left-0 right-0 z-40 bg-fp-card border border-fp-border rounded-xl mt-1 max-h-96 overflow-y-auto shadow-2xl">
            {libraryLoading ? (
              <p className="text-fp-muted text-sm p-4">Searching...</p>
            ) : (
              <>
                <div className="p-3 space-y-1">
                  {libraryResults.map(prod => {
                    const prices = (prod.product_library_pricing || []).sort((a, b) => a.your_cost - b.your_cost)
                    const selected = librarySelectedVendor[prod.id] || prices[0]
                    const isChecked = librarySelectedItems.has(prod.id)
                    return (
                      <div key={prod.id}
                        className={`rounded-lg p-3 border transition-colors cursor-pointer ${isChecked ? 'border-[#C8622A] bg-[#C8622A]/5' : 'border-fp-border hover:border-[#3a4d65]'}`}
                        onClick={() => setLibrarySelectedItems(prev => { const next = new Set(prev); next.has(prod.id) ? next.delete(prod.id) : next.add(prod.id); return next })}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <input type="checkbox" checked={isChecked} readOnly className="accent-fp-brand mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-fp-text text-sm font-semibold truncate">{prod.item_name}</p>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {prod.manufacturer && <span className="text-fp-muted text-xs">{prod.manufacturer}</span>}
                                {prod.part_number && <span className="text-fp-muted text-xs font-mono bg-fp-inset px-1.5 py-0.5 rounded">{prod.part_number}</span>}
                                <SpecTag url={prod.part_number ? specFor(prod.part_number) : null} />
                                {prod.category && <span className="text-fp-muted text-xs">{prod.category}</span>}
                                {prod._fromCatalog && <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400">{prod._catalogLabel}</span>}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right" onClick={e => e.stopPropagation()}>
                            {prod._ownProduct ? (
                              <div>
                                {prod._tierPrice?.customer_price_unit
                                  ? <p className="text-[#C8622A] text-sm font-semibold">${Number(prod._tierPrice.customer_price_unit).toFixed(2)}</p>
                                  : <span className="text-fp-muted text-xs">No price</span>}
                                {prod.msrp > 0 && <p className="text-fp-muted text-xs">MSRP ${Number(prod.msrp).toFixed(2)}{prod._tierPrice?.discount_percent ? ` · ${prod._tierPrice.discount_percent}% off` : ''}</p>}
                              </div>
                            ) : prod._fromCatalog ? (
                              <div>
                                {prod.msrp && <p className="text-fp-muted text-xs">MSRP ${Number(prod.msrp).toFixed(2)}</p>}
                                <span className="text-xs text-yellow-400">Add pricing in library</span>
                              </div>
                            ) : prices.length === 0 ? (
                              <span className="text-fp-muted text-xs">No pricing</span>
                            ) : prices.length === 1 ? (
                              <div>
                                <p className="text-[#C8622A] text-sm font-semibold">${Number(prices[0].your_cost).toFixed(2)}</p>
                                <p className="text-fp-muted text-xs">{prices[0].vendor}</p>
                                {(() => { const days = prices[0].pricing_date ? Math.floor((new Date() - new Date(prices[0].pricing_date)) / (1000 * 60 * 60 * 24)) : null; if (days > 120) return <span className="text-xs text-red-400">⚠ Stale — will RFQ</span>; if (days > 30) return <span className="text-xs text-yellow-400">{days}d old</span>; return <span className="text-xs text-green-400">Current</span> })()}
                              </div>
                            ) : (
                              <div>
                                <select
                                  value={selected?.id || ''}
                                  onChange={e => { const picked = prices.find(p => p.id === e.target.value); setLibrarySelectedVendor(prev => ({ ...prev, [prod.id]: picked })) }}
                                  className="bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand mb-1"
                                >
                                  {prices.map(p => <option key={p.id} value={p.id}>{p.vendor} — ${Number(p.your_cost).toFixed(2)}</option>)}
                                </select>
                                {(() => {
                                  if (!selected || prices.length < 2) return null
                                  const best = prices[0]
                                  if (best.id === selected.id) return null
                                  const pct = ((selected.your_cost - best.your_cost) / best.your_cost * 100)
                                  if (pct > 5) return null
                                  return <p className="text-blue-400 text-xs">💡 {best.vendor} is {pct.toFixed(1)}% less (${Number(best.your_cost).toFixed(2)})</p>
                                })()}
                                {(() => { const days = selected?.pricing_date ? Math.floor((new Date() - new Date(selected.pricing_date)) / (1000 * 60 * 60 * 24)) : null; if (days > 120) return <span className="text-xs text-red-400 block">⚠ Stale — will RFQ</span>; if (days > 30) return <span className="text-xs text-yellow-400 block">{days}d old</span>; return <span className="text-xs text-green-400 block">Current</span> })()}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {librarySelectedItems.size > 0 && (
                  <div className="border-t border-fp-border px-4 py-3 flex items-center justify-between sticky bottom-0 bg-fp-card">
                    <p className="text-fp-muted text-xs">{librarySelectedItems.size} item{librarySelectedItems.size !== 1 ? 's' : ''} selected</p>
                    <button onClick={onAddLibraryItems} className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">Add to BOM →</button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>}

      <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
        <h3 className="text-fp-text font-bold text-lg">BOM Line Items ({lineItems.length})</h3>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Column picker — always available */}
          <div className="relative" ref={colMenuRef}>
            <button
              onClick={() => setColMenuOpen(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${colMenuOpen ? 'border-fp-brand/50 bg-fp-brand/10 text-fp-brand' : 'border-fp-border text-fp-muted hover:text-fp-text hover:border-fp-muted'}`}
              title="Configure visible columns"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" /></svg>
              Columns
            </button>
            {colMenuOpen && (
              <div className="absolute right-0 top-full mt-1 z-50 bg-fp-card border border-fp-border rounded-xl shadow-2xl p-4 w-52">
                <p className="text-fp-text text-xs font-semibold mb-3">Show / Hide Columns</p>
                <div className="space-y-2.5 mb-4">
                  {COL_DEFS.map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer group" onClick={() => toggleCol(key)}>
                      <span className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${col(key) ? 'bg-fp-brand border-fp-brand' : 'border-fp-border group-hover:border-fp-muted'}`}>
                        {col(key) && <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7"/></svg>}
                      </span>
                      <span className="text-fp-text text-xs">{label}</span>
                    </label>
                  ))}
                </div>
                <button
                  onClick={saveAsDefault}
                  className="w-full text-xs bg-fp-inset hover:bg-fp-hover text-fp-muted hover:text-fp-text py-1.5 rounded-lg transition-colors"
                >
                  Save as my default
                </button>
              </div>
            )}
          </div>

        {canEdit && (!editingBOM ? (
          <div className="flex items-center gap-2">
            {/* Edit BOM — primary action */}
            <button onClick={onStartEditing} className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm font-semibold hover:bg-fp-hover transition-colors">
              Edit BOM
            </button>

            {/* Manufacturers build BOMs with their Product Wizard instead of AI BOM */}
            {isMfr && onOpenProductWizard && (
              <button onClick={() => { onOpenProductWizard(); setAiOpen(false); setMoreOpen(false) }}
                className="bg-fp-brand text-white px-3 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                🧭 Product Wizard
              </button>
            )}

            {/* AI Tools dropdown — only shown when at least one AI feature is enabled */}
            {((features.aiBom && !isMfr) || features.drawingReader || features.specReader) && (
              <div className="relative" ref={aiRef}>
                <button
                  onClick={() => { setAiOpen(o => !o); setMoreOpen(false) }}
                  className="bg-purple-600 text-white px-3 py-2 rounded-lg text-sm font-semibold hover:bg-purple-700 transition-colors flex items-center gap-1.5">
                  ✨ AI Tools
                  <svg className="w-3 h-3 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {aiOpen && (
                  <div className="absolute right-0 top-full mt-1 z-50 bg-fp-card border border-fp-border rounded-xl shadow-2xl min-w-[170px] py-1 overflow-hidden">
                    {features.aiBom && !isMfr && (
                      <button onClick={() => { setAiOpen(false); onOpenAIBOMModal() }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                        ✨ AI Build BOM
                      </button>
                    )}
                    {features.drawingReader && (
                      <button onClick={() => { setAiOpen(false); onOpenDrawingModal() }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                        📐 Read Drawing
                      </button>
                    )}
                    {features.specReader && (
                      <button onClick={() => { setAiOpen(false); onOpenSpecModal() }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                        📋 Read Spec
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* More overflow menu */}
            <div className="relative" ref={moreRef}>
              <button
                onClick={() => { setMoreOpen(o => !o); setAiOpen(false) }}
                className="bg-fp-inset text-fp-text px-3 py-2 rounded-lg text-sm font-semibold hover:bg-fp-hover transition-colors flex items-center gap-1">
                ···
              </button>
              {moreOpen && (
                <div className="absolute right-0 top-full mt-1 z-50 bg-fp-card border border-fp-border rounded-xl shadow-2xl min-w-[190px] py-1 overflow-hidden">
                  {orgType !== 'manufacturer' && (
                    <button onClick={() => { setMoreOpen(false); onOpenRFQModal() }}
                      className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                      Send RFQs
                    </button>
                  )}
                  {orgType !== 'manufacturer' && (
                  <button
                    onClick={() => { setMoreOpen(false); onAddToLibrary && onAddToLibrary() }}
                    disabled={selectedForPO.size === 0}
                    title={selectedForPO.size === 0 ? 'Check items below to select' : `Add ${selectedForPO.size} item${selectedForPO.size !== 1 ? 's' : ''} to your product library`}
                    className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                    {selectedForPO.size > 0 ? `Add to Library (${selectedForPO.size})` : 'Add to Library'}
                  </button>
                  )}
                  <button onClick={() => { setMoreOpen(false); onLoadTemplate() }}
                    className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                    Load Template
                  </button>
                  <button onClick={() => { setMoreOpen(false); onOpenSaveTemplateModal() }}
                    className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                    Save as Template
                  </button>
                  <label className="w-full block px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors cursor-pointer">
                    Upload Excel
                    <input type="file" accept=".xlsx,.xls,.csv" onChange={e => { setMoreOpen(false); onExcelUpload(e) }} className="hidden" />
                  </label>
                  {onExportBom && lineItems.length > 0 && (
                    <>
                      <button onClick={() => { setMoreOpen(false); onExportBom('xlsx') }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                        Export Excel
                      </button>
                      <button onClick={() => { setMoreOpen(false); onExportBom('csv') }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                        Export CSV
                      </button>
                    </>
                  )}
                  {orgType === 'manufacturer' && (
                    <button onClick={() => { setMoreOpen(false); onOpenCatalogSearch() }}
                      className="w-full text-left px-4 py-2.5 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                      + From Catalog
                    </button>
                  )}
                  {proposal?.status === 'Won' && lineItems.length > 0 && orgType === 'manufacturer' && (
                    <>
                      <div className="border-t border-fp-border my-1" />
                      <button onClick={() => { setMoreOpen(false); onOpenOrderModal() }}
                        className="w-full text-left px-4 py-2.5 text-sm text-fp-brand font-semibold hover:bg-fp-inset transition-colors">
                        Convert to Order
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <button onClick={onCancelEditing} className="px-4 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">Cancel</button>
            <button onClick={onSaveBOM} disabled={saving} className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">{saving ? 'Saving...' : 'Save BOM'}</button>
          </div>
        ))}
        </div>
      </div>

      {/* RFQ Status */}
      {rfqRequests.length > 0 && (
        <div className="bg-fp-card rounded-xl p-5 mb-4">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-fp-text font-bold">RFQ Status</h3>
            <span className="text-fp-muted text-xs">{rfqRequests.filter(r => r.status === 'responded').length} of {rfqRequests.length} responded</span>
          </div>
          <div className="space-y-3">
            {rfqRequests.map(rfq => {
              const isResponded = rfq.status === 'responded'
              const isExpired = rfq.expires_at && new Date(rfq.expires_at) < new Date() && !isResponded
              const itemCount = rfq.line_item_ids?.length || 0
              return (
                <div key={rfq.id} className={`rounded-xl p-4 border ${
                  isResponded ? 'bg-green-500/10 border-green-500/20' :
                  isExpired ? 'bg-red-500/10 border-red-500/20' :
                  'bg-fp-inset border-fp-border'
                }`}>
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <p className="text-fp-text font-semibold text-sm">{rfq.vendor_name}</p>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          isResponded ? 'bg-green-500/20 text-green-400' :
                          isExpired ? 'bg-red-500/20 text-red-400' :
                          'bg-yellow-500/20 text-yellow-400'
                        }`}>
                          {isResponded ? '✓ Responded' : isExpired ? '⚠ Expired' : 'Pending'}
                        </span>
                      </div>
                      <p className="text-fp-muted text-xs">{itemCount} item{itemCount !== 1 ? 's' : ''} · Sent {new Date(rfq.sent_at || rfq.created_at).toLocaleDateString()}</p>
                      {isResponded && rfq.vendor_quote_number && (
                        <p className="text-[#C8622A] text-xs mt-1 font-semibold">Quote # {rfq.vendor_quote_number}</p>
                      )}
                      {isResponded && rfq.vendor_quote_expiry && (
                        <p className="text-fp-muted text-xs">Expires {new Date(rfq.vendor_quote_expiry).toLocaleDateString()}</p>
                      )}
                      {isResponded && rfq.vendor_notes && (
                        <p className="text-fp-muted text-xs mt-1 italic">"{rfq.vendor_notes}"</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      {!isResponded && rfq.expires_at && (
                        <p className={`text-xs ${isExpired ? 'text-red-400' : 'text-fp-muted'}`}>
                          {isExpired ? 'Expired' : `Due ${new Date(rfq.expires_at).toLocaleDateString()}`}
                        </p>
                      )}
                      {isResponded && rfq.vendor_response_pdf_url && (
                        <a href={rfq.vendor_response_pdf_url} target="_blank" rel="noopener noreferrer"
                          className="text-xs text-[#C8622A] hover:text-fp-text transition-colors">
                          View Quote PDF →
                        </a>
                      )}
                      {rfq.token && (
                        <button
                          onClick={() => navigator.clipboard.writeText(`https://app.goforgept.com/rfq-response/${rfq.token}`)}
                          className="text-xs text-fp-muted hover:text-fp-text transition-colors">
                          Copy Link
                        </button>
                      )}
                      {onDeleteRFQ && (
                        <button
                          onClick={() => onDeleteRFQ(rfq)}
                          className="text-xs text-red-400 hover:text-red-300 transition-colors">
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* BOM View Mode */}
      {!editingBOM ? (
        lineItems.length === 0 ? (
          <p className="text-fp-muted">No line items yet. Click Edit BOM to add items.</p>
        ) : (
          <div className="space-y-6">
            {(() => {
              const ViewTable = ({ items }) => (
                <>
                  {/* Mobile card layout */}
                  <div className="lg:hidden space-y-2">
                    {items.map((item) => {
                      const isOrdered = item.po_status === 'PO Sent' || item.po_status === 'Received'
                      return (
                        <div key={item.id} className={`rounded-lg border p-3 transition-colors ${selectedForPO.has(item.id) ? 'border-[#C8622A]/40 bg-[#C8622A]/5' : 'border-fp-border bg-fp-inset'}`}>
                          <div className="flex items-start gap-2">
                            {!isOrdered && (
                              <input type="checkbox" className="accent-fp-brand cursor-pointer mt-0.5 flex-shrink-0"
                                checked={selectedForPO.has(item.id)}
                                onChange={() => setSelectedForPO(prev => {
                                  const next = new Set(prev)
                                  next.has(item.id) ? next.delete(item.id) : next.add(item.id)
                                  return next
                                })} />
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-fp-text text-sm font-semibold">{item.item_name}</p>
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                                {item.manufacturer && <span className="text-fp-muted text-xs">{item.manufacturer}</span>}
                                {item.part_number_sku && <SpecPart partNumber={item.part_number_sku} url={specFor(item.part_number_sku)} className="text-fp-muted text-xs font-mono" />}
                                {item.category && <span className="text-fp-muted text-xs">{item.category}</span>}
                                {item.vendor && <span className="text-fp-muted text-xs">{item.vendor}</span>}
                              </div>
                              <div className="flex items-center justify-between mt-2">
                                <div className="flex items-center gap-3">
                                  <span className="text-fp-muted text-xs">Qty: <span className="text-fp-text font-semibold">{item.quantity}</span></span>
                                  {col('your_cost') && item.your_cost_unit && <span className="text-fp-muted text-xs">Cost: ${fmt(item.your_cost_unit)}</span>}
                                  {isMfr && col('msrp') && item.msrp_unit && <span className="text-fp-muted text-xs">MSRP: ${fmt(item.msrp_unit)}</span>}
                                  {isMfr && col('discount') && lineDiscount(item) != null && <span className="text-fp-muted text-xs">−{fmtDisc(item)}</span>}
                                  {col('unit_price') && (
                                    <span className="text-xs">
                                      {canEdit && onSaveLinePrice && editingPrice?.type === 'bom' && editingPrice?.id === item.id ? (
                                        <input type="number" min="0" step="0.01" autoFocus
                                          value={editingPrice.value}
                                          onChange={e => setEditingPrice(p => ({ ...p, value: e.target.value }))}
                                          onBlur={() => { onSaveLinePrice(item.id, editingPrice.value, item.quantity); setEditingPrice(null) }}
                                          onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditingPrice(null) }}
                                          className="w-20 bg-fp-inset text-fp-text border border-fp-brand rounded px-2 py-0.5 text-xs focus:outline-none"
                                        />
                                      ) : (
                                        <span onClick={() => canEdit && onSaveLinePrice && setEditingPrice({ type: 'bom', id: item.id, value: String(item.customer_price_unit || 0) })}
                                          className={`text-fp-text ${canEdit && onSaveLinePrice ? 'cursor-text underline underline-offset-2 decoration-dotted' : ''}`}>
                                          ${fmt(item.customer_price_unit)}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                {col('total') && <span className="text-fp-text text-sm font-bold">${fmt(item.customer_price_total)}</span>}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between mt-2 pt-2 border-t border-fp-border/50">
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded ${item.po_status === 'PO Sent' ? 'bg-blue-500/20 text-blue-400' : item.pricing_status === 'RFQ Sent' ? 'bg-yellow-500/20 text-yellow-400' : item.pricing_status === 'Confirmed' ? 'bg-green-500/20 text-green-400' : 'bg-fp-inset text-fp-muted'}`}>
                              {item.po_status || item.pricing_status}
                            </span>
                            <label className="flex items-center gap-1.5 text-fp-muted text-xs cursor-pointer">
                              <input type="checkbox" checked={!!item.recurring} onChange={() => onToggleRecurring(item.id, !!item.recurring)} className="accent-fp-brand cursor-pointer" />
                              Recurring
                              {termBadge(item) && <> · {termBadge(item)}</>}
                            </label>
                          </div>
                          {item.recurring && proposal?.status === 'Won' && (
                            <input type="date" value={renewalDates[item.id] || item.renewal_date || ''} onChange={e => onSaveRenewalDate(item.id, e.target.value)}
                              className="mt-2 w-full bg-fp-inset text-[#C8622A] border border-[#C8622A]/40 rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                          )}
                        </div>
                      )
                    })}
                  </div>
                  {/* Desktop table */}
                  <div className="hidden lg:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-fp-border">
                          <th className="py-2 pr-2 w-8">
                            <input type="checkbox" className="accent-fp-brand"
                              checked={items.filter(l => !l.po_status || l.po_status === 'Confirmed' || l.po_status === 'Needs Pricing').every(l => selectedForPO.has(l.id)) && items.some(l => !l.po_status || l.po_status === 'Confirmed' || l.po_status === 'Needs Pricing')}
                              onChange={() => {
                                const orderable = items.filter(l => !l.po_status || l.po_status === 'Confirmed' || l.po_status === 'Needs Pricing')
                                const allSelected = orderable.every(l => selectedForPO.has(l.id))
                                setSelectedForPO(prev => {
                                  const next = new Set(prev)
                                  orderable.forEach(l => allSelected ? next.delete(l.id) : next.add(l.id))
                                  return next
                                })
                              }} />
                          </th>
                          <th className="text-fp-muted text-left py-2 pr-4">Item</th>
                          {col('mfr') && <th className="text-fp-muted text-left py-2 pr-4">Mfr</th>}
                          {col('part_number') && <th className="text-fp-muted text-left py-2 pr-4">Part #</th>}
                          {col('category') && <th className="text-fp-muted text-left py-2 pr-4">Category</th>}
                          {col('vendor') && <th className="text-fp-muted text-left py-2 pr-4">Vendor</th>}
                          <th className="text-fp-muted text-right py-2 pr-4">Qty</th>
                          {col('your_cost') && <th className="text-fp-muted text-right py-2 pr-4">Your Cost</th>}
                          {isMfr && col('msrp') && <th className="text-fp-muted text-right py-2 pr-4">MSRP</th>}
                          {isMfr && col('discount') && <th className="text-fp-muted text-right py-2 pr-4">Discount</th>}
                          {col('unit_price') && <th className="text-fp-muted text-right py-2 pr-4">{isMfr ? 'Dealer Price' : 'Unit Price'}</th>}
                          {!isMfr && col('msrp') && <th className="text-fp-muted text-right py-2 pr-4">MSRP</th>}
                          {col('total') && <th className="text-fp-muted text-right py-2 pr-4">Total</th>}
                          {featureComplianceFields && <th className="text-fp-muted text-left py-2 pr-4">Lead Time</th>}
                          {featureComplianceFields && <th className="text-fp-muted text-left py-2 pr-4">COO</th>}
                          {featureComplianceFields && <th className="text-fp-muted text-left py-2 pr-4">Berry</th>}
                          <th className="text-fp-muted text-left py-2">Status</th>
                          <th className="text-fp-muted text-center py-2 pr-2 text-xs">Recurring</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => {
                          const isOrdered = item.po_status === 'PO Sent' || item.po_status === 'Received'
                          return (
                            <tr key={item.id} className={`border-b border-fp-border/50 ${selectedForPO.has(item.id) ? 'bg-[#C8622A]/5' : ''}`}>
                              <td className="pr-2 py-3">
                                {!isOrdered && (
                                  <input type="checkbox" className="accent-fp-brand cursor-pointer"
                                    checked={selectedForPO.has(item.id)}
                                    onChange={() => setSelectedForPO(prev => {
                                      const next = new Set(prev)
                                      next.has(item.id) ? next.delete(item.id) : next.add(item.id)
                                      return next
                                    })} />
                                )}
                              </td>
                              <td className="text-fp-text py-3 pr-4">{item.item_name}</td>
                              {col('mfr') && <td className="text-fp-muted py-3 pr-4">{item.manufacturer || '—'}</td>}
                              {col('part_number') && <td className="text-fp-muted py-3 pr-4">{item.part_number_sku ? <SpecPart partNumber={item.part_number_sku} url={specFor(item.part_number_sku)} /> : '—'}</td>}
                              {col('category') && <td className="text-fp-muted py-3 pr-4">{item.category}</td>}
                              {col('vendor') && <td className="text-fp-muted py-3 pr-4">{item.vendor}</td>}
                              <td className="text-fp-text py-3 pr-4 text-right">{item.quantity}</td>
                              {col('your_cost') && <td className="text-fp-muted py-3 pr-4 text-right">{item.your_cost_unit ? `$${fmt(item.your_cost_unit)}` : '—'}</td>}
                              {isMfr && col('msrp') && <td className="text-fp-muted py-3 pr-4 text-right">{item.msrp_unit ? `$${fmt(item.msrp_unit)}` : '—'}</td>}
                              {isMfr && col('discount') && <td className="text-fp-muted py-3 pr-4 text-right">{fmtDisc(item)}</td>}
                              {col('unit_price') && <td className="py-2 pr-4 text-right">
                                {canEdit && onSaveLinePrice && editingPrice?.type === 'bom' && editingPrice?.id === item.id ? (
                                  <input
                                    type="number" min="0" step="0.01" autoFocus
                                    value={editingPrice.value}
                                    onChange={e => setEditingPrice(p => ({ ...p, value: e.target.value }))}
                                    onBlur={() => { onSaveLinePrice(item.id, editingPrice.value, item.quantity); setEditingPrice(null) }}
                                    onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditingPrice(null) }}
                                    className="w-24 bg-fp-inset text-fp-text border border-fp-brand rounded px-2 py-0.5 text-xs text-right focus:outline-none"
                                  />
                                ) : (
                                  <span
                                    onClick={() => canEdit && onSaveLinePrice && setEditingPrice({ type: 'bom', id: item.id, value: String(item.customer_price_unit || 0) })}
                                    className={`text-fp-text text-sm ${canEdit && onSaveLinePrice ? 'cursor-text hover:bg-fp-inset rounded px-1 -mx-1 transition-colors' : ''}`}
                                    title={canEdit && onSaveLinePrice ? 'Click to edit price' : undefined}
                                  >${fmt(item.customer_price_unit)}</span>
                                )}
                              </td>}
                              {!isMfr && col('msrp') && <td className="text-fp-muted py-3 pr-4 text-right">{item.msrp_unit ? `$${fmt(item.msrp_unit)}` : '—'}</td>}
                              {col('total') && <td className="text-fp-text py-3 pr-4 text-right">${fmt(item.customer_price_total)}</td>}
                              {featureComplianceFields && <td className="text-fp-muted py-3 pr-4 text-sm">{item.lead_time || '—'}</td>}
                              {featureComplianceFields && <td className="text-fp-muted py-3 pr-4 text-sm">{item.country_of_origin || '—'}</td>}
                              {featureComplianceFields && <td className="text-fp-muted py-3 pr-4 text-sm">{item.berry_compliance || '—'}</td>}
                              <td className="py-3">
                                <div className="flex flex-col gap-1">
                                  <span className={`text-xs font-semibold px-2 py-1 rounded ${item.po_status === 'PO Sent' ? 'bg-blue-500/20 text-blue-400' : item.pricing_status === 'RFQ Sent' ? 'bg-yellow-500/20 text-yellow-400' : item.pricing_status === 'Confirmed' ? 'bg-green-500/20 text-green-400' : 'bg-fp-inset text-fp-muted'}`}>
                                    {item.po_status || item.pricing_status}
                                  </span>
                                  {item.rfq_expires_at && item.pricing_status === 'RFQ Sent' && (() => {
                                    const expired = new Date(item.rfq_expires_at) < new Date()
                                    return expired ? <span className="text-xs font-semibold px-2 py-1 rounded bg-red-500/20 text-red-400">⚠ Pricing Expired</span> : <span className="text-xs px-2 py-0.5 rounded bg-fp-inset text-fp-muted">Exp {new Date(item.rfq_expires_at).toLocaleDateString()}</span>
                                  })()}
                                </div>
                              </td>
                              <td className="py-3 pr-2 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <input type="checkbox" checked={!!item.recurring} onChange={() => onToggleRecurring(item.id, !!item.recurring)} className="accent-fp-brand cursor-pointer" title="Mark as recurring" />
                                  {termBadge(item)}
                                  {item.recurring && proposal?.status === 'Won' && (
                                    <input type="date" value={renewalDates[item.id] || item.renewal_date || ''} onChange={e => onSaveRenewalDate(item.id, e.target.value)}
                                      className="bg-fp-inset text-[#C8622A] border border-[#C8622A]/40 rounded px-1 py-0.5 text-xs focus:outline-none focus:border-fp-brand w-28" />
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )

              const unsectioned = lineItems.filter(l => !l.section_id)
              const materialsTotal = lineItems.reduce((sum, item) => sum + (item.customer_price_total || 0), 0)
              const laborTotal = proposal?.labor_items?.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0) || 0
              const taxRate = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
              const taxAmount = materialsTotal * (taxRate / 100)

              return (
                <>
                  {unsectioned.length > 0 && (
                    <div>
                      {sections.length > 0 && (
                        <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">General</p>
                      )}
                      <ViewTable items={unsectioned} />
                    </div>
                  )}

                  {proposalLocations.length > 0 && (() => {
                    // Group sections by location
                    const renderSection = (section) => {
                      const secItems = lineItems.filter(l => l.section_id === section.id)
                      if (secItems.length === 0 && (!section.labor_items || section.labor_items.length === 0)) return null
                      const secMat = secItems.reduce((s, l) => s + (l.customer_price_total || 0), 0)
                      const secLab = section.include_labor ? (section.labor_items || []).reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0) : 0
                      const secTotal = secMat + secLab
                      return (
                        <div key={section.id} className="border border-fp-border rounded-xl overflow-hidden">
                          <div className="flex items-center justify-between px-4 py-3 bg-fp-inset border-b border-fp-border">
                            <div className="flex items-center gap-2">
                              <div className="w-1.5 h-5 rounded-full bg-[#C8622A]" />
                              <span className="text-fp-text font-semibold text-sm">{section.name || 'Untitled Section'}</span>
                            </div>
                            <span className="text-fp-muted text-xs">Section Total: <span className="text-fp-text font-bold">${secTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                          </div>
                          <div className="p-4">
                            {secItems.length > 0 && <ViewTable items={secItems} />}
                            {section.include_labor && (section.labor_items || []).filter(l => l.role).length > 0 && (
                              <div className="mt-4 pt-4 border-t border-fp-border">
                                <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Section Labor</p>
                                <table className="w-full text-sm">
                                  <thead><tr className="border-b border-fp-border">{['Role','Qty','Unit','Total'].map(h => <th key={h} className="text-fp-muted text-left py-2 pr-4 font-normal text-xs">{h}</th>)}</tr></thead>
                                  <tbody>{(section.labor_items || []).filter(l => l.role).map((l, i) => <tr key={i} className="border-b border-fp-border/30"><td className="text-fp-text py-2 pr-4">{l.role}</td><td className="text-fp-muted py-2 pr-4">{l.quantity}</td><td className="text-fp-muted py-2 pr-4">{l.unit || 'hr'}</td><td className="text-fp-text py-2 pr-4">${fmt(parseFloat(l.customer_price) || 0)}</td></tr>)}</tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    }
                    return (
                      <>
                        {proposalLocations.map(loc => {
                          const locSections = sections.filter(s => s.proposal_location_id === loc.id)
                          if (locSections.length === 0) return null
                          const locMat = locSections.reduce((sum, s) => sum + lineItems.filter(l => l.section_id === s.id).reduce((ss, l) => ss + (l.customer_price_total || 0), 0), 0)
                          const locLab = locSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
                          const locTotal = locMat + locLab
                          return (
                            <div key={loc.id} className="border border-fp-border rounded-xl overflow-hidden">
                              <div className="flex items-center justify-between px-4 py-3 bg-fp-inset/60 border-b border-fp-border">
                                <div className="flex items-center gap-2">
                                  <span className="text-fp-brand font-bold text-sm">{loc.name || 'Unnamed Location'}</span>
                                  {(loc.city || loc.state) && <span className="text-fp-muted text-xs">{[loc.city, loc.state].filter(Boolean).join(', ')}</span>}
                                </div>
                                <span className="text-fp-muted text-xs">Location Total: <span className="text-fp-text font-bold">${locTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                              </div>
                              <div className="p-3 space-y-3">
                                {locSections.map(renderSection)}
                              </div>
                            </div>
                          )
                        })}
                        {sections.filter(s => !s.proposal_location_id).map(section => {
                          const secItems = lineItems.filter(l => l.section_id === section.id)
                          if (secItems.length === 0 && (!section.labor_items || section.labor_items.length === 0)) return null
                          return renderSection(section)
                        })}
                      </>
                    )
                  })()}

                  {proposalLocations.length === 0 && sections.map(section => {
                    const secItems = lineItems.filter(l => l.section_id === section.id)
                    if (secItems.length === 0 && (!section.labor_items || section.labor_items.length === 0)) return null
                    const secMat = secItems.reduce((s, l) => s + (l.customer_price_total || 0), 0)
                    const secLab = section.include_labor ? (section.labor_items || []).reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0) : 0
                    const secTotal = secMat + secLab
                    return (
                      <div key={section.id} className="border border-fp-border rounded-xl overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 bg-fp-inset border-b border-fp-border">
                          <div className="flex items-center gap-2">
                            <div className="w-1.5 h-5 rounded-full bg-[#C8622A]" />
                            <span className="text-fp-text font-semibold text-sm">{section.name || 'Untitled Section'}</span>
                          </div>
                          <span className="text-fp-muted text-xs">Section Total: <span className="text-fp-text font-bold">${secTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                        </div>
                        <div className="p-4">
                          {secItems.length > 0 && <ViewTable items={secItems} />}
                          {section.include_labor && (section.labor_items || []).filter(l => l.role).length > 0 && (
                            <div className="mt-4 pt-4 border-t border-fp-border">
                              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Section Labor</p>
                              <table className="w-full text-sm">
                                <thead>
                                  <tr className="border-b border-fp-border">
                                    {['Role', 'Qty', 'Unit', 'Total'].map(h => <th key={h} className="text-fp-muted text-left py-2 pr-4 font-normal text-xs">{h}</th>)}
                                  </tr>
                                </thead>
                                <tbody>
                                  {(section.labor_items || []).filter(l => l.role).map((l, i) => {
                                    const laborKey = `sec-${section.id}-${i}`
                                    return (
                                    <tr key={i} className="border-b border-fp-border/30">
                                      <td className="text-fp-text py-2 pr-4">{l.role}</td>
                                      <td className="text-fp-muted py-2 pr-4">{l.quantity}</td>
                                      <td className="text-fp-muted py-2 pr-4">{l.unit || 'hr'}</td>
                                      <td className="py-2 pr-4">
                                        {canEdit && onSaveLaborPrice && editingPrice?.type === 'labor' && editingPrice?.id === laborKey ? (
                                          <input type="number" min="0" step="0.01" autoFocus
                                            value={editingPrice.value}
                                            onChange={e => setEditingPrice(p => ({ ...p, value: e.target.value }))}
                                            onBlur={() => { onSaveLaborPrice(laborKey, editingPrice.value); setEditingPrice(null) }}
                                            onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditingPrice(null) }}
                                            className="w-24 bg-fp-inset text-fp-text border border-fp-brand rounded px-2 py-0.5 text-xs text-right focus:outline-none"
                                          />
                                        ) : (
                                          <span
                                            onClick={() => canEdit && onSaveLaborPrice && setEditingPrice({ type: 'labor', id: laborKey, value: String(parseFloat(l.customer_price) || 0) })}
                                            className={`text-fp-text text-sm ${canEdit && onSaveLaborPrice ? 'cursor-text hover:bg-fp-inset rounded px-1 -mx-1 transition-colors' : ''}`}
                                          >${fmt(parseFloat(l.customer_price) || 0)}</span>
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
                      </div>
                    )
                  })}

                  {proposal?.labor_items?.filter(l => l.role).length > 0 && (
                    <div className="border border-fp-border rounded-xl overflow-hidden">
                      <div className="px-4 py-3 bg-fp-inset border-b border-fp-border">
                        <span className="text-fp-text font-semibold text-sm">Labor</span>
                      </div>
                      <div className="p-4">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-fp-border">
                              {['Role','Qty','Unit','Total'].map(h => <th key={h} className="text-fp-muted text-left py-2 pr-4 font-normal text-xs">{h}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {proposal.labor_items.filter(l => l.role).map((l, i) => {
                              const laborKey = `gen-${i}`
                              return (
                              <tr key={i} className="border-b border-fp-border/30">
                                <td className="text-fp-text py-2 pr-4">{l.role}</td>
                                <td className="text-fp-muted py-2 pr-4">{l.quantity}</td>
                                <td className="text-fp-muted py-2 pr-4">{l.unit || 'hr'}</td>
                                <td className="py-2 pr-4">
                                  {canEdit && onSaveLaborPrice && editingPrice?.type === 'labor' && editingPrice?.id === laborKey ? (
                                    <input type="number" min="0" step="0.01" autoFocus
                                      value={editingPrice.value}
                                      onChange={e => setEditingPrice(p => ({ ...p, value: e.target.value }))}
                                      onBlur={() => { onSaveLaborPrice(laborKey, editingPrice.value); setEditingPrice(null) }}
                                      onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditingPrice(null) }}
                                      className="w-24 bg-fp-inset text-fp-text border border-fp-brand rounded px-2 py-0.5 text-xs text-right focus:outline-none"
                                    />
                                  ) : (
                                    <span
                                      onClick={() => canEdit && onSaveLaborPrice && setEditingPrice({ type: 'labor', id: laborKey, value: String(parseFloat(l.customer_price) || 0) })}
                                      className={`text-fp-text text-sm ${canEdit && onSaveLaborPrice ? 'cursor-text hover:bg-fp-inset rounded px-1 -mx-1 transition-colors' : ''}`}
                                    >${fmt(parseFloat(l.customer_price) || 0)}</span>
                                  )}
                                </td>
                              </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {(() => {
                    const sectionLaborTotal = sections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
                    const allLaborTotal = laborTotal + sectionLaborTotal
                    const shippingFeeView = parseFloat(proposal?.shipping_fee) || 0
                    const adjustedGrandTotal = materialsTotal + allLaborTotal + taxAmount + shippingFeeView
                    return (
                      <div className="border-t border-fp-border pt-4 mt-4 space-y-1.5">
                        <div className="flex justify-between text-sm"><span className="text-fp-muted font-semibold">Materials Total</span><span className="text-fp-text font-bold">${materialsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                        {allLaborTotal > 0 && <div className="flex justify-between text-sm"><span className="text-fp-muted font-semibold">Labor Total</span><span className="text-fp-text font-bold">${allLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
                        {taxRate > 0 && <div className="flex justify-between text-sm"><span className="text-fp-muted font-semibold">Tax ({taxRate}% on materials)</span><span className="text-fp-text font-bold">${taxAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
                        {shippingFeeView > 0 && <div className="flex justify-between text-sm"><span className="text-fp-muted font-semibold">{proposal?.shipping_description || 'Shipping & Handling'}</span><span className="text-fp-text font-bold">${shippingFeeView.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
                        <div className="flex justify-between border-t border-fp-border pt-2 mt-1"><span className="text-fp-muted font-semibold">Grand Total</span><span className="text-[#C8622A] font-bold text-lg">${adjustedGrandTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                      </div>
                    )
                  })()}
                </>
              )
            })()}
          </div>
        )
      ) : (
        /* BOM Edit Mode */
        <div>
          <div className="flex items-center justify-between mb-4">
            <p className="text-fp-muted text-xs">
              {editSections.length > 0 ? `${editSections.length} section${editSections.length !== 1 ? 's' : ''} — items without a section appear in General` : 'No sections — add a section to group items by area or system'}
            </p>
            <div className="flex items-center gap-2">
              {canEdit && (
                <button onClick={onAddProposalLocation} className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-fp-hover transition-colors">
                  + Add Location
                </button>
              )}
              {canEdit && (
                <button onClick={onAddSection} className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-fp-hover transition-colors">
                  + Add Section
                </button>
              )}
            </div>
          </div>

          {/* Locations Panel */}
          {canEdit && proposalLocations.length > 0 && (
            <div className="border border-fp-border rounded-xl overflow-hidden mb-4">
              <div className="flex items-center justify-between px-4 py-2.5 bg-fp-inset border-b border-fp-border">
                <span className="text-fp-text text-xs font-semibold uppercase tracking-wide">Locations</span>
              </div>
              <div className="divide-y divide-fp-border">
                {proposalLocations.map(loc => (
                  <div key={loc.id} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
                    <input
                      type="text"
                      value={loc.name}
                      onChange={e => onUpdateProposalLocation(loc.id, 'name', e.target.value)}
                      placeholder="Location name (e.g. Site A, Building 1)"
                      className="flex-1 min-w-[140px] bg-transparent text-fp-text text-sm font-medium focus:outline-none placeholder-fp-muted"
                    />
                    <input
                      type="text"
                      value={loc.address || ''}
                      onChange={e => onUpdateProposalLocation(loc.id, 'address', e.target.value)}
                      placeholder="Address"
                      className="w-36 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand"
                    />
                    <input
                      type="text"
                      value={loc.city || ''}
                      onChange={e => onUpdateProposalLocation(loc.id, 'city', e.target.value)}
                      placeholder="City"
                      className="w-24 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand"
                    />
                    <input
                      type="text"
                      value={loc.state || ''}
                      onChange={e => onUpdateProposalLocation(loc.id, 'state', e.target.value)}
                      placeholder="ST"
                      className="w-14 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand"
                    />
                    <button onClick={() => onDeleteProposalLocation(loc.id)} className="text-fp-muted hover:text-red-400 text-xs transition-colors ml-auto">✕</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bulk Edit Bar */}
          <div className="flex items-center gap-2 mb-4 p-3 bg-fp-inset rounded-lg border border-fp-border flex-wrap">
            <span className="text-fp-muted text-xs font-semibold whitespace-nowrap">
              Bulk Edit {bulkSelectedLines.size > 0 ? <span className="text-[#C8622A]">({bulkSelectedLines.size} selected)</span> : <span className="text-fp-muted">(check rows below)</span>}
            </span>
            <select value={bulkField} onChange={e => { setBulkField(e.target.value); setBulkValue('') }}
              className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
              <option value="">— Field —</option>
              <option value="manufacturer">Manufacturer</option>
              <option value="category">Category</option>
              <option value="vendor">Vendor</option>
              <option value="markup_percent">Markup %</option>
              {editSections.length > 0 && <option value="section">Move to Section</option>}
            </select>
            {bulkField === 'category' ? (
              <select value={bulkValue} onChange={e => setBulkValue(e.target.value)} className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
                <option value="">— Category —</option>
                {categories.map(c => <option key={c}>{c}</option>)}
              </select>
            ) : bulkField === 'vendor' ? (
              <select value={bulkValue} onChange={e => setBulkValue(e.target.value)} className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
                <option value="">— Vendor —</option>
                {vendors.map(v => <option key={v.id} value={v.vendor_name}>{v.vendor_name}</option>)}
              </select>
            ) : bulkField === 'section' ? (
              <select value={bulkValue} onChange={e => setBulkValue(e.target.value)} className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
                <option value="">— Section —</option>
                <option value="general">General (no section)</option>
                {editSections.map(s => <option key={s.id} value={s.id}>{s.name || 'Untitled Section'}</option>)}
              </select>
            ) : (
              <input type={bulkField === 'markup_percent' ? 'number' : 'text'} placeholder={bulkField ? `Enter ${bulkField}` : ''} value={bulkValue} onChange={e => setBulkValue(e.target.value)} disabled={!bulkField}
                className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand disabled:opacity-40" />
            )}
            <button onClick={onApplyBulkEdit} disabled={!bulkField || !bulkValue || bulkSelectedLines.size === 0}
              className="bg-fp-brand text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-40 whitespace-nowrap">
              Apply to Selected
            </button>
            {bulkSelectedLines.size > 0 && (
              <button onClick={() => setBulkSelectedLines(new Set())} className="text-fp-muted hover:text-fp-text text-xs transition-colors">Clear</button>
            )}
          </div>

          {/* BOM Table */}
          {(() => {
            const newLineDefaults = { proposal_id: proposalId, item_name: '', part_number_sku: '', quantity: '', unit: 'ea', category: '', vendor: '', your_cost_unit: '', markup_percent: String(defaultMarkup), customer_price_unit: '', customer_price_total: '', msrp_unit: '', lead_time: '', country_of_origin: '', berry_compliance: '', pricing_status: 'Needs Pricing' }
            const inputCls = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
            const BOMTable = ({ sectionId, sectionLabel }) => {
              const sectionLines = editLines
                .map((l, i) => ({ ...l, _idx: i }))
                .filter(l => sectionId === 'general' ? !l.section_id : l.section_id === sectionId)
              const addLine = () => setEditLines(prev => [...prev, { ...newLineDefaults, section_id: sectionId === 'general' ? null : sectionId }])
              // Manufacturer discount % off MSRP — typed as a draft, applied on blur (sets the dealer price)
              const discountInput = (line, i, cls) => {
                const k = `d_${i}`
                const current = lineDiscount(line)
                return (
                  <input type="number" placeholder={parseFloat(line.msrp_unit) > 0 ? '0' : 'Set MSRP'} disabled={!(parseFloat(line.msrp_unit) > 0)}
                    value={gpmDraft[k] !== undefined ? gpmDraft[k] : (current == null ? '' : String(current))}
                    onChange={e => setGpmDraft(d => ({ ...d, [k]: e.target.value }))}
                    onBlur={e => {
                      const v = parseFloat(e.target.value)
                      if (!isNaN(v) && v >= 0 && v <= 100) onUpdateEditLine(i, 'discount_percent', v)
                      setGpmDraft(d => { const n = { ...d }; delete n[k]; return n })
                    }}
                    onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                    className={cls + ' disabled:opacity-50'} />
                )
              }
              return (
                <div className="mb-2">
                  {/* Mobile card layout */}
                  <div className="lg:hidden space-y-3">
                    {sectionLines.map(line => {
                      const i = line._idx
                      const rowKey = line.id || line.item_name + line.quantity
                      return (
                        <div key={i} className={`rounded-xl border p-3 space-y-2 ${bulkSelectedLines.has(rowKey) ? 'border-[#C8622A]/40 bg-[#C8622A]/5' : 'border-fp-border bg-fp-inset'}`}>
                          {/* Item name */}
                          <input type="text" placeholder="Item name" value={line.item_name || ''} onChange={e => onUpdateEditLine(i, 'item_name', e.target.value)} className={inputCls} />
                          {/* Mfr + Part # */}
                          <div className="grid grid-cols-2 gap-2">
                            <input type="text" placeholder="Manufacturer" value={line.manufacturer || ''} onChange={e => onUpdateEditLine(i, 'manufacturer', e.target.value)} className={inputCls} />
                            <div className="flex items-center gap-1">
                              <input type="text" placeholder="Part #" value={line.part_number_sku || ''} onChange={e => onUpdateEditLine(i, 'part_number_sku', e.target.value)} className={inputCls} />
                              <SpecIcon url={specFor(line.part_number_sku)} />
                            </div>
                          </div>
                          {/* Qty + Unit + Category */}
                          <div className="grid grid-cols-3 gap-2">
                            <input type="number" placeholder="Qty" value={line.quantity || ''} onChange={e => onUpdateEditLine(i, 'quantity', e.target.value)} className={inputCls} />
                            <select value={line.unit || 'ea'} onChange={e => onUpdateEditLine(i, 'unit', e.target.value)} className={inputCls}>
                              {['ea','ft','lot','hr','box','roll'].map(u => <option key={u}>{u}</option>)}
                            </select>
                            <select value={line.category || ''} onChange={e => onUpdateEditLine(i, 'category', e.target.value)} className={inputCls}>
                              <option value="">Category</option>
                              {categories.map(c => <option key={c}>{c}</option>)}
                            </select>
                          </div>
                          {/* Vendor */}
                          {!isMfr && <>
                          <select value={vendors.some(v => v.vendor_name === line.vendor) ? line.vendor : (line.vendor ? '__other__' : '')}
                            onChange={e => onUpdateEditLine(i, 'vendor', e.target.value === '__other__' ? '__custom__' : e.target.value)}
                            className={inputCls}>
                            <option value="">— Vendor —</option>
                            {vendors.map(v => <option key={v.id} value={v.vendor_name}>{v.vendor_name}</option>)}
                            <option value="__other__">Other...</option>
                          </select>
                          {line.vendor && !vendors.some(v => v.vendor_name === line.vendor) && (
                            <input type="text" placeholder="Vendor name" value={line.vendor === '__custom__' ? '' : line.vendor}
                              onChange={e => onUpdateEditLine(i, 'vendor', e.target.value || '__custom__')}
                              className="w-full bg-fp-inset text-fp-text border border-[#C8622A]/40 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                          )}
                          </>}
                          {/* Costs */}
                          {isMfr ? (
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="text-fp-muted text-xs mb-1 block">MSRP</label>
                                <input type="number" placeholder="0.00" value={line.msrp_unit || ''} onChange={e => onUpdateEditLine(i, 'msrp_unit', e.target.value)} className={inputCls} />
                              </div>
                              <div>
                                <label className="text-fp-muted text-xs mb-1 block">Discount %</label>
                                {discountInput(line, i, inputCls)}
                              </div>
                              <div>
                                <label className="text-fp-muted text-xs mb-1 block">Dealer Price</label>
                                <input type="number" placeholder="0.00" value={line.customer_price_unit || ''} onChange={e => onUpdateEditLine(i, 'customer_price_unit', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand font-semibold" />
                              </div>
                            </div>
                          ) : (
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="text-fp-muted text-xs mb-1 block">Your Cost</label>
                              <input type="number" placeholder="0.00" value={line.your_cost_unit || ''} onChange={e => onUpdateEditLine(i, 'your_cost_unit', e.target.value)} className={inputCls} />
                            </div>
                            <div>
                              <label className="text-fp-muted text-xs mb-1 block">{markupMode === 'markup' ? 'Markup %' : 'GPM %'}</label>
                              {markupMode === 'markup' ? (
                                <input type="number" placeholder={String(defaultMarkup)} value={line.markup_percent || ''} onChange={e => onUpdateEditLine(i, 'markup_percent', e.target.value)} className={inputCls} />
                              ) : (
                                <input type="number"
                                  placeholder={line.markup_percent ? (parseFloat(line.markup_percent) / (100 + parseFloat(line.markup_percent)) * 100).toFixed(1) : (defaultMarkup / (100 + defaultMarkup) * 100).toFixed(1)}
                                  value={gpmDraft[i] !== undefined ? gpmDraft[i] : (line.markup_percent ? (parseFloat(line.markup_percent) / (100 + parseFloat(line.markup_percent)) * 100).toFixed(1) : '')}
                                  onChange={e => setGpmDraft(d => ({ ...d, [i]: e.target.value }))}
                                  onBlur={e => {
                                    const g = parseFloat(e.target.value)
                                    if (!isNaN(g) && g >= 0 && g < 100) onUpdateEditLine(i, 'markup_percent', (g / (100 - g) * 100).toFixed(2))
                                    else if (e.target.value === '') onUpdateEditLine(i, 'markup_percent', '')
                                    setGpmDraft(d => { const n = { ...d }; delete n[i]; return n })
                                  }}
                                  className="w-full bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                              )}
                            </div>
                            <div>
                              <label className="text-fp-muted text-xs mb-1 block">Customer Price</label>
                              <input type="number" placeholder="0.00" value={line.customer_price_unit || ''} onChange={e => onUpdateEditLine(i, 'customer_price_unit', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand font-semibold" />
                            </div>
                          </div>
                          )}
                          {featureMsrp && !isMfr && (
                            <input type="number" placeholder="MSRP" value={line.msrp_unit || ''} onChange={e => onUpdateEditLine(i, 'msrp_unit', e.target.value)} className={inputCls} />
                          )}
                          {featureComplianceFields && (
                            <div className="grid grid-cols-3 gap-2">
                              <input type="text" placeholder="Lead time" value={line.lead_time || ''} onChange={e => onUpdateEditLine(i, 'lead_time', e.target.value)} className={inputCls} />
                              <input type="text" placeholder="COO" value={line.country_of_origin || ''} onChange={e => onUpdateEditLine(i, 'country_of_origin', e.target.value)} className={inputCls} />
                              <input type="text" placeholder="Berry" value={line.berry_compliance || ''} onChange={e => onUpdateEditLine(i, 'berry_compliance', e.target.value)} className={inputCls} />
                            </div>
                          )}
                          {/* Footer row: bulk select + recurring + move + delete */}
                          <div className="flex items-center gap-3 pt-1 border-t border-fp-border/50">
                            <label className="flex items-center gap-1.5 text-xs text-fp-muted cursor-pointer">
                              <input type="checkbox" className="accent-fp-brand" checked={bulkSelectedLines.has(rowKey)}
                                onChange={() => setBulkSelectedLines(prev => { const next = new Set(prev); next.has(rowKey) ? next.delete(rowKey) : next.add(rowKey); return next })} />
                              Bulk
                            </label>
                            <label className="flex items-center gap-1.5 text-xs text-fp-muted cursor-pointer">
                              <input type="checkbox" checked={!!line.recurring} onChange={e => onUpdateEditLine(i, 'recurring', e.target.checked)} className="accent-fp-brand cursor-pointer" />
                              Recurring
                              {termBadge(line) && <> · {termBadge(line)}</>}
                            </label>
                            <div className="flex-1" />
                            {editSections.length > 0 && (
                              <button onClick={() => onMoveLineToSection(i)}
                                className="text-fp-muted hover:text-[#C8622A] text-xs transition-colors">⇄ Move</button>
                            )}
                            <button onClick={() => setEditLines(prev => prev.filter((_, idx) => idx !== i))}
                              className="text-red-400 hover:text-red-300 text-xs transition-colors">✕ Remove</button>
                          </div>
                        </div>
                      )
                    })}
                    <button onClick={addLine} className="w-full text-center py-3 rounded-xl border border-dashed border-fp-border text-[#C8622A] hover:border-[#C8622A]/50 text-sm transition-colors">
                      + Add Item{sectionLabel ? ` to ${sectionLabel}` : ''}
                    </button>
                  </div>
                  {/* Desktop table */}
                  <div className="hidden lg:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-fp-border">
                          <th className="w-5 py-2 pr-1" />
                          <th className="py-2 pr-2 w-8">
                            <input type="checkbox" className="accent-fp-brand"
                              checked={sectionLines.length > 0 && sectionLines.every(l => bulkSelectedLines.has(l.id || l.item_name + l.quantity))}
                              onChange={() => {
                                const keys = sectionLines.map(l => l.id || l.item_name + l.quantity)
                                const allSel = keys.every(k => bulkSelectedLines.has(k))
                                setBulkSelectedLines(prev => {
                                  const next = new Set(prev)
                                  keys.forEach(k => allSel ? next.delete(k) : next.add(k))
                                  return next
                                })
                              }} />
                          </th>
                          {(isMfr ? ['Item Name', 'Manufacturer', 'Part #', 'Qty', 'Unit', 'Category'] : ['Item Name', 'Manufacturer', 'Part #', 'Qty', 'Unit', 'Category', 'Vendor', 'Your Cost']).map(h => (
                            <th key={h} className="text-fp-muted text-left py-2 pr-2 font-normal text-xs">{h}</th>
                          ))}
                          {!isMfr && <th className="py-2 pr-2">
                            <span className="text-fp-muted font-normal text-xs whitespace-nowrap">
                              {markupMode === 'markup' ? 'Markup %' : 'GPM %'}
                            </span>
                          </th>}
                          {[...(isMfr ? ['MSRP', 'Discount %', 'Dealer Price'] : ['Customer Price', ...(featureMsrp ? ['MSRP'] : [])]), ...(featureComplianceFields ? ['Lead Time', 'COO', 'Berry'] : []), '🔄', ...(editSections.length > 0 ? ['Move'] : []), ''].map(h => (
                            <th key={h} className="text-fp-muted text-left py-2 pr-2 font-normal text-xs">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sectionLines.map(line => {
                          const i = line._idx
                          const rowKey = line.id || line.item_name + line.quantity
                          const isDragging = dragRowIdx === i
                          const isDragOver = dragOverRowIdx === i && dragRowIdx !== i
                          return (
                            <tr
                              key={i}
                              draggable
                              onDragStart={() => setDragRowIdx(i)}
                              onDragEnd={() => { setDragRowIdx(null); setDragOverRowIdx(null) }}
                              onDragOver={e => { e.preventDefault(); if (dragRowIdx !== null && dragOverRowIdx !== i) setDragOverRowIdx(i) }}
                              onDrop={e => {
                                e.preventDefault()
                                if (dragRowIdx !== null && dragRowIdx !== i) {
                                  setEditLines(prev => {
                                    const next = [...prev]
                                    const [moved] = next.splice(dragRowIdx, 1)
                                    next.splice(dragRowIdx < i ? i - 1 : i, 0, moved)
                                    return next
                                  })
                                }
                                setDragRowIdx(null)
                                setDragOverRowIdx(null)
                              }}
                              className={`border-b transition-opacity ${isDragOver ? 'border-t-2 border-t-[#C8622A] border-b-fp-border/30' : 'border-fp-border/30'} ${bulkSelectedLines.has(rowKey) ? 'bg-[#C8622A]/5' : ''} ${isDragging ? 'opacity-40' : ''}`}
                            >
                              <td className="pr-1 py-1 cursor-grab active:cursor-grabbing text-fp-muted hover:text-fp-text select-none text-center" title="Drag to reorder">⠿</td>
                              <td className="pr-2 py-1">
                                <input type="checkbox" className="accent-fp-brand cursor-pointer"
                                  checked={bulkSelectedLines.has(rowKey)}
                                  onChange={() => setBulkSelectedLines(prev => {
                                    const next = new Set(prev)
                                    next.has(rowKey) ? next.delete(rowKey) : next.add(rowKey)
                                    return next
                                  })} />
                              </td>
                              {[['item_name','text','Item name'],['manufacturer','text','Manufacturer'],['part_number_sku','text','Part #'],['quantity','number','Qty']].map(([field,type,placeholder]) => (
                                <td key={field} className="pr-2 py-1">
                                  <div className="flex items-center gap-0.5">
                                    <input type={type} placeholder={placeholder} value={line[field] || ''} onChange={e => onUpdateEditLine(i, field, e.target.value)}
                                      className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                    {field === 'part_number_sku' && <SpecIcon url={specFor(line.part_number_sku)} />}
                                  </div>
                                </td>
                              ))}
                              <td className="pr-2 py-1">
                                <select value={line.unit || 'ea'} onChange={e => onUpdateEditLine(i, 'unit', e.target.value)} className="bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">
                                  {['ea','ft','lot','hr','box','roll'].map(u => <option key={u}>{u}</option>)}
                                </select>
                              </td>
                              <td className="pr-2 py-1">
                                <select value={line.category || ''} onChange={e => onUpdateEditLine(i, 'category', e.target.value)} className="bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">
                                  <option value="">Category</option>
                                  {categories.map(c => <option key={c}>{c}</option>)}
                                </select>
                              </td>
                              {isMfr ? (<>
                              <td className="pr-2 py-1">
                                <input type="number" placeholder="MSRP" value={line.msrp_unit || ''} onChange={e => onUpdateEditLine(i, 'msrp_unit', e.target.value)}
                                  className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </td>
                              <td className="pr-2 py-1">
                                {discountInput(line, i, 'w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand')}
                              </td>
                              <td className="pr-2 py-1">
                                <input type="number" placeholder="0.00" value={line.customer_price_unit || ''} onChange={e => onUpdateEditLine(i, 'customer_price_unit', e.target.value)}
                                  className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </td>
                              </>) : (<>
                              <td className="pr-2 py-1 min-w-[120px]">
                                <select value={vendors.some(v => v.vendor_name === line.vendor) ? line.vendor : (line.vendor ? '__other__' : '')}
                                  onChange={e => onUpdateEditLine(i, 'vendor', e.target.value === '__other__' ? '__custom__' : e.target.value)}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">
                                  <option value="">— Vendor —</option>
                                  {vendors.map(v => <option key={v.id} value={v.vendor_name}>{v.vendor_name}</option>)}
                                  <option value="__other__">Other...</option>
                                </select>
                                {line.vendor && !vendors.some(v => v.vendor_name === line.vendor) && (
                                  <input type="text" placeholder="Vendor name" value={line.vendor === '__custom__' ? '' : line.vendor}
                                    onChange={e => onUpdateEditLine(i, 'vendor', e.target.value || '__custom__')}
                                    className="w-full mt-1 bg-fp-inset text-fp-text border border-[#C8622A]/40 rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                )}
                              </td>
                              <td className="pr-2 py-1">
                                <input type="number" placeholder="0.00" value={line.your_cost_unit || ''} onChange={e => onUpdateEditLine(i, 'your_cost_unit', e.target.value)}
                                  className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </td>
                              <td className="pr-2 py-1">
                                {markupMode === 'markup' ? (
                                  <input type="number" placeholder={String(defaultMarkup)} value={line.markup_percent || ''} onChange={e => onUpdateEditLine(i, 'markup_percent', e.target.value)}
                                    className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                ) : (
                                  <input type="number" placeholder={line.markup_percent ? (parseFloat(line.markup_percent) / (100 + parseFloat(line.markup_percent)) * 100).toFixed(1) : (defaultMarkup / (100 + defaultMarkup) * 100).toFixed(1)}
                                    value={gpmDraft[i] !== undefined ? gpmDraft[i] : (line.markup_percent ? (parseFloat(line.markup_percent) / (100 + parseFloat(line.markup_percent)) * 100).toFixed(1) : '')}
                                    onChange={e => setGpmDraft(d => ({ ...d, [i]: e.target.value }))}
                                    onBlur={e => {
                                      const g = parseFloat(e.target.value)
                                      if (!isNaN(g) && g >= 0 && g < 100) onUpdateEditLine(i, 'markup_percent', (g / (100 - g) * 100).toFixed(2))
                                      else if (e.target.value === '') onUpdateEditLine(i, 'markup_percent', '')
                                      setGpmDraft(d => { const n = { ...d }; delete n[i]; return n })
                                    }}
                                    className="w-16 bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                )}
                              </td>
                              <td className="pr-2 py-1">
                                <input type="number" placeholder="0.00" value={line.customer_price_unit || ''} onChange={e => onUpdateEditLine(i, 'customer_price_unit', e.target.value)}
                                  className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </td>
                              {featureMsrp && (
                                <td className="pr-2 py-1">
                                  <input type="number" placeholder="MSRP" value={line.msrp_unit || ''} onChange={e => onUpdateEditLine(i, 'msrp_unit', e.target.value)}
                                    className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                </td>
                              )}
                              </>)}
                              {featureComplianceFields && (
                                <td className="pr-2 py-1">
                                  <input type="text" placeholder="Lead time" value={line.lead_time || ''} onChange={e => onUpdateEditLine(i, 'lead_time', e.target.value)}
                                    className="w-24 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                </td>
                              )}
                              {featureComplianceFields && (
                                <td className="pr-2 py-1">
                                  <input type="text" placeholder="COO" value={line.country_of_origin || ''} onChange={e => onUpdateEditLine(i, 'country_of_origin', e.target.value)}
                                    className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                </td>
                              )}
                              {featureComplianceFields && (
                                <td className="pr-2 py-1">
                                  <input type="text" placeholder="Berry status" value={line.berry_compliance || ''} onChange={e => onUpdateEditLine(i, 'berry_compliance', e.target.value)}
                                    className="w-28 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                </td>
                              )}
                              <td className="py-1 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <input type="checkbox" checked={!!line.recurring} onChange={e => onUpdateEditLine(i, 'recurring', e.target.checked)} className="accent-fp-brand cursor-pointer" title="Recurring" />
                                  {termBadge(line)}
                                </div>
                              </td>
                              {editSections.length > 0 && (
                                <td className="py-1">
                                  <button onClick={() => onMoveLineToSection(i)}
                                    className="bg-fp-inset hover:bg-[#C8622A]/20 hover:text-[#C8622A] text-fp-muted text-xs px-2 py-1 rounded transition-colors whitespace-nowrap" title="Move to section">⇄ Move</button>
                                </td>
                              )}
                              <td className="py-1">
                                <button onClick={() => setEditLines(prev => prev.filter((_, idx) => idx !== i))} className="text-fp-muted hover:text-red-400 text-xs">✕</button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    <button onClick={addLine} className="mt-2 text-[#C8622A] hover:text-fp-text text-xs transition-colors">
                      + Add Item{sectionLabel ? ` to ${sectionLabel}` : ''}
                    </button>
                  </div>
                </div>
              )
            }

            return (
              <div className="space-y-6">
                <div className={`flex justify-end ${isMfr ? 'hidden' : ''}`}>
                  <button
                    onClick={() => { setMarkupMode(m => m === 'markup' ? 'gpm' : 'markup'); setGpmDraft({}); setLaborGpmDraft({}) }}
                    className="text-xs text-fp-brand hover:text-fp-text transition-colors underline underline-offset-2 whitespace-nowrap"
                    title="Toggle between Markup % and Gross Profit Margin %"
                  >
                    {markupMode === 'markup' ? 'Switch to GPM %' : 'Switch to Markup %'}
                  </button>
                </div>
                <div>
                  {editSections.length > 0 && (
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-fp-muted text-xs font-semibold uppercase tracking-wide">General</span>
                      <span className="text-fp-muted text-xs">— items not assigned to a section</span>
                    </div>
                  )}
                  {BOMTable({ sectionId: "general", sectionLabel: null })}
                </div>

                {proposalLocations.length > 0 && (() => {
                  const renderEditSection = (section) => (
                    <div key={section.id} className="border border-fp-border rounded-xl overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3 bg-fp-inset border-b border-fp-border flex-wrap">
                      <div className="w-1.5 h-6 rounded-full bg-[#C8622A] flex-shrink-0" />
                      <input type="text" value={section.name} onChange={e => onUpdateSection(section.id, 'name', e.target.value)}
                        placeholder="Section name (e.g. Floor 1, Server Room)"
                        className="flex-1 min-w-[120px] bg-transparent text-fp-text font-semibold text-sm focus:outline-none placeholder-[#2a3d55]" />
                      {proposalLocations.length > 0 && (
                        <select
                          value={section.proposal_location_id || ''}
                          onChange={e => onUpdateSection(section.id, 'proposal_location_id', e.target.value || null)}
                          className="bg-fp-card text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">
                          <option value="">— No location —</option>
                          {proposalLocations.map(l => (
                            <option key={l.id} value={l.id}>{l.name || 'Unnamed Location'}</option>
                          ))}
                        </select>
                      )}
                      {offersLabor && <label className="flex items-center gap-2 cursor-pointer">
                        <span className="text-fp-muted text-xs">Include Labor</span>
                        <button onClick={() => onUpdateSection(section.id, 'include_labor', !section.include_labor)}
                          className={`w-9 h-5 rounded-full transition-colors relative ${section.include_labor ? 'bg-[#C8622A]' : 'bg-fp-inset'}`}>
                          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${section.include_labor ? 'left-4' : 'left-0.5'}`} />
                        </button>
                      </label>}
                      <button onClick={() => onDuplicateSection(section.id)} className="text-fp-muted hover:text-fp-brand text-xs transition-colors">⧉ Duplicate</button>
                      <button onClick={() => onDeleteSection(section.id)} className="text-fp-muted hover:text-red-400 text-xs transition-colors">✕ Remove</button>
                    </div>
                    <div className="p-4">
                      {BOMTable({ sectionId: section.id, sectionLabel: section.name || 'this section' })}
                      {offersLabor && section.include_labor && (
                        <div className="mt-4 pt-4 border-t border-fp-border">
                          <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-3">Section Labor</p>
                          {/* Mobile cards */}
                          <div className="lg:hidden space-y-3">
                            {(section.labor_items || []).map((item, idx) => {
                              const draftKey = `s_${section.id}_${idx}`
                              return (
                                <div key={idx} className="rounded-xl border border-fp-border bg-fp-inset p-3 space-y-2">
                                  <input type="text" placeholder="Role" list="labor-roles-list" value={item.role || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'role', e.target.value)} className={inputCls} />
                                  <div className="grid grid-cols-2 gap-2">
                                    <input type="number" placeholder="Qty" value={item.quantity || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'quantity', e.target.value)} className={inputCls} />
                                    <select value={item.unit || 'hr'} onChange={e => onUpdateSectionLabor(section.id, idx, 'unit', e.target.value)} className={inputCls}>
                                      {['hr','day','lot'].map(u => <option key={u}>{u}</option>)}
                                    </select>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div><label className="text-fp-muted text-xs mb-1 block">Your Cost</label><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'your_cost', e.target.value)} className={inputCls} /></div>
                                    <div>
                                      <label className="text-fp-muted text-xs mb-1 block">{markupMode === 'markup' ? 'Markup %' : 'GPM %'}</label>
                                      {markupMode === 'markup' ? (
                                        <input type="number" placeholder="0" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'markup', e.target.value)} className={inputCls} />
                                      ) : (
                                        <input type="number" placeholder="0"
                                          value={laborGpmDraft[draftKey] !== undefined ? laborGpmDraft[draftKey] : (item.markup != null && item.markup !== '' ? (parseFloat(item.markup) / (100 + parseFloat(item.markup)) * 100).toFixed(1) : '')}
                                          onChange={e => setLaborGpmDraft(d => ({ ...d, [draftKey]: e.target.value }))}
                                          onBlur={e => { const g = parseFloat(e.target.value); if (!isNaN(g) && g >= 0 && g < 100) onUpdateSectionLabor(section.id, idx, 'markup', (g / (100 - g) * 100).toFixed(2)); setLaborGpmDraft(d => { const n = { ...d }; delete n[draftKey]; return n }) }}
                                          className="w-full bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                                      )}
                                    </div>
                                    <div><label className="text-fp-muted text-xs mb-1 block">Total</label><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'customer_price', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand font-semibold" /></div>
                                  </div>
                                  <div className="flex justify-end pt-1 border-t border-fp-border/50">
                                    <button onClick={() => onRemoveSectionLaborLine(section.id, idx)} className="text-red-400 hover:text-red-300 text-xs transition-colors">✕ Remove</button>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                          {/* Desktop table */}
                          <div className="hidden lg:block overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="border-b border-fp-border">
                                  {['Role','Qty','Unit','Your Cost/hr', markupMode === 'markup' ? 'Markup %' : 'GPM %','Total Labor',''].map(h => (
                                    <th key={h} className="text-fp-muted text-left py-2 pr-2 font-normal text-xs">{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {(section.labor_items || []).map((item, idx) => {
                                  const draftKey = `s_${section.id}_${idx}`
                                  return (
                                  <tr key={idx} className="border-b border-fp-border/30">
                                    <td className="pr-2 py-1"><input type="text" placeholder="Role" list="labor-roles-list" value={item.role || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'role', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1"><input type="number" placeholder="0" value={item.quantity || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'quantity', e.target.value)} className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1"><select value={item.unit || 'hr'} onChange={e => onUpdateSectionLabor(section.id, idx, 'unit', e.target.value)} className="bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">{['hr','day','lot'].map(u => <option key={u}>{u}</option>)}</select></td>
                                    <td className="pr-2 py-1"><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'your_cost', e.target.value)} className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1">
                                      {markupMode === 'markup' ? (
                                        <input type="number" placeholder="0" min="0" max="999" step="0.1" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'markup', e.target.value)} className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                      ) : (
                                        <input type="number" placeholder="0" min="0" max="99.9" step="0.1"
                                          value={laborGpmDraft[draftKey] !== undefined ? laborGpmDraft[draftKey] : (item.markup != null && item.markup !== '' ? (parseFloat(item.markup) / (100 + parseFloat(item.markup)) * 100).toFixed(1) : '')}
                                          onChange={e => setLaborGpmDraft(d => ({ ...d, [draftKey]: e.target.value }))}
                                          onBlur={e => { const g = parseFloat(e.target.value); if (!isNaN(g) && g >= 0 && g < 100) onUpdateSectionLabor(section.id, idx, 'markup', (g / (100 - g) * 100).toFixed(2)); setLaborGpmDraft(d => { const n = { ...d }; delete n[draftKey]; return n }) }}
                                          className="w-16 bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                                      )}
                                    </td>
                                    <td className="pr-2 py-1"><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'customer_price', e.target.value)} className="w-20 bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand font-semibold" /></td>
                                    <td className="py-1"><button onClick={() => onRemoveSectionLaborLine(section.id, idx)} className="text-fp-muted hover:text-red-400 text-xs">✕</button></td>
                                  </tr>
                                  )
                                })}
                              </tbody>
                            </table>
                          </div>
                          <button onClick={() => onAddSectionLaborLine(section.id)} className="mt-2 text-[#C8622A] hover:text-fp-text text-xs transition-colors">+ Add Labor</button>
                        </div>
                      )}
                      {/* Section Shipping */}
                      <div className="mt-3 pt-3 border-t border-fp-border/50">
                        {(section._shipping_open || section.shipping_fee != null) ? (
                          <>
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide">Section Shipping</p>
                              <button onClick={() => onUpdateSectionFields(section.id, { _shipping_open: false, shipping_fee: null, shipping_your_cost: null, shipping_description: null, _shipping_markup: undefined })} className="text-fp-muted hover:text-red-400 text-xs transition-colors">Remove</button>
                            </div>
                            <div className="grid grid-cols-4 gap-2">
                              <div className="col-span-2 sm:col-span-1">
                                <p className="text-fp-muted text-xs mb-1">Description</p>
                                <input type="text" value={section.shipping_description || ''} placeholder="Shipping & Handling"
                                  onChange={e => onUpdateSectionFields(section.id, { shipping_description: e.target.value })}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Your Cost</p>
                                <input type="number" min="0" step="0.01" value={section.shipping_your_cost ?? ''}
                                  onChange={e => {
                                    const cost = parseFloat(e.target.value) || 0
                                    const markup = parseFloat(section._shipping_markup ?? defaultMarkup ?? 35)
                                    const price = cost > 0 ? parseFloat((cost * (1 + markup / 100)).toFixed(2)) : null
                                    onUpdateSectionFields(section.id, { shipping_your_cost: e.target.value === '' ? null : parseFloat(e.target.value) || 0, shipping_fee: price })
                                  }}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Markup %</p>
                                <input type="number" min="0" step="0.1"
                                  value={section._shipping_markup ?? (parseFloat(section.shipping_your_cost) > 0 && parseFloat(section.shipping_fee) > 0 ? ((parseFloat(section.shipping_fee) / parseFloat(section.shipping_your_cost) - 1) * 100).toFixed(1) : String(defaultMarkup || 35))}
                                  onChange={e => {
                                    const cost = parseFloat(section.shipping_your_cost) || 0
                                    const markup = parseFloat(e.target.value) || 0
                                    const price = cost > 0 ? parseFloat((cost * (1 + markup / 100)).toFixed(2)) : null
                                    onUpdateSectionFields(section.id, { _shipping_markup: e.target.value, shipping_fee: price })
                                  }}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Customer Price</p>
                                <input type="number" min="0" step="0.01" value={section.shipping_fee ?? ''}
                                  onChange={e => {
                                    const price = parseFloat(e.target.value) || 0
                                    const cost = parseFloat(section.shipping_your_cost) || 0
                                    const markup = cost > 0 && price > 0 ? String(((price / cost - 1) * 100).toFixed(1)) : (section._shipping_markup ?? String(defaultMarkup || 35))
                                    onUpdateSectionFields(section.id, { shipping_fee: e.target.value === '' ? null : parseFloat(e.target.value) || 0, _shipping_markup: markup })
                                  }}
                                  className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand font-semibold" />
                              </div>
                            </div>
                          </>
                        ) : (
                          <button onClick={() => onUpdateSectionFields(section.id, { _shipping_open: true, _shipping_markup: String(defaultMarkup || 35) })} className="text-fp-muted hover:text-fp-text text-xs transition-colors">+ Add Shipping</button>
                        )}
                      </div>
                      {(() => {
                        const secLines = editLines.filter(l => l.section_id === section.id)
                        const secMat = secLines.reduce((s,l) => s+((parseFloat(l.customer_price_unit)||0)*(parseFloat(l.quantity)||0)),0)
                        const secLab = section.include_labor ? (section.labor_items||[]).reduce((s,l) => s+(parseFloat(l.customer_price)||0),0) : 0
                        const secShip = parseFloat(section.shipping_fee) || 0
                        const secCostMat = secLines.reduce((s,l) => s+((parseFloat(l.your_cost_unit)||0)*(parseFloat(l.quantity)||0)),0)
                        const secCostLab = section.include_labor ? (section.labor_items||[]).reduce((s,l) => s+((parseFloat(l.your_cost)||0)*(parseFloat(l.quantity)||0)),0) : 0
                        const secTotal = secMat + secLab + secShip
                        const secCost = secCostMat + secCostLab + (parseFloat(section.shipping_your_cost) || 0)
                        const secMargin = secTotal > 0 ? ((secTotal-secCost)/secTotal*100).toFixed(1) : '0.0'
                        return (
                          <div className="flex justify-between items-center mt-3 pt-3 border-t border-fp-border text-xs">
                            <div className="flex gap-4">
                              <span className="text-fp-muted">Materials: <span className="text-fp-text font-semibold">${secMat.toLocaleString('en-US',{minimumFractionDigits:2})}</span></span>
                              {section.include_labor && secLab > 0 && <span className="text-fp-muted">Labor: <span className="text-fp-text font-semibold">${secLab.toLocaleString('en-US',{minimumFractionDigits:2})}</span></span>}
                              {secShip > 0 && <span className="text-fp-muted">Shipping: <span className="text-fp-text font-semibold">${secShip.toLocaleString('en-US',{minimumFractionDigits:2})}</span></span>}
                              {!isMfr && <span className="text-fp-muted">Margin: <span className="text-[#C8622A] font-semibold">{secMargin}%</span></span>}
                            </div>
                            <span className="text-fp-muted">Section Total: <span className="text-fp-text font-bold">${secTotal.toLocaleString('en-US',{minimumFractionDigits:2})}</span></span>
                          </div>
                        )
                      })()}
                    </div>
                  </div>
                  )

                  // Grouped render (locations exist)
                  return (
                    <>
                      {proposalLocations.map(loc => {
                        const locSections = editSections.filter(s => s.proposal_location_id === loc.id)
                        return (
                          <div key={loc.id} className="border border-fp-border rounded-xl overflow-hidden">
                            <div className="flex items-center gap-2 px-4 py-2.5 bg-fp-inset/60 border-b border-fp-border flex-wrap">
                              <span className="text-fp-brand font-bold text-sm">{loc.name || 'Unnamed Location'}</span>
                              {(loc.city || loc.state) && <span className="text-fp-muted text-xs">{[loc.city, loc.state].filter(Boolean).join(', ')}</span>}
                              <span className="text-fp-muted text-xs ml-auto">{locSections.length} section{locSections.length !== 1 ? 's' : ''}</span>
                              <button onClick={() => onCopyLocation(loc.id)} className="text-fp-muted hover:text-fp-brand text-xs transition-colors">⧉ Copy Location</button>
                            </div>
                            <div className="p-3 space-y-3">
                              {locSections.length === 0
                                ? <p className="text-fp-muted text-xs py-2 text-center">No sections tagged to this location yet</p>
                                : locSections.map(renderEditSection)}
                            </div>
                          </div>
                        )
                      })}
                      {editSections.filter(s => !s.proposal_location_id).length > 0 && (
                        <div className="border border-dashed border-fp-border rounded-xl overflow-hidden">
                          <div className="px-4 py-2 bg-fp-inset/30 border-b border-fp-border">
                            <span className="text-fp-muted text-xs font-semibold uppercase tracking-wide">No Location</span>
                          </div>
                          <div className="p-3 space-y-3">
                            {editSections.filter(s => !s.proposal_location_id).map(renderEditSection)}
                          </div>
                        </div>
                      )}
                    </>
                  )
                })()}

                {proposalLocations.length === 0 && editSections.map(section => (
                  <div key={section.id} className="border border-fp-border rounded-xl overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3 bg-fp-inset border-b border-fp-border flex-wrap">
                      <div className="w-1.5 h-6 rounded-full bg-[#C8622A] flex-shrink-0" />
                      <input type="text" value={section.name} onChange={e => onUpdateSection(section.id, 'name', e.target.value)}
                        placeholder="Section name (e.g. Floor 1, Server Room)"
                        className="flex-1 min-w-[120px] bg-transparent text-fp-text font-semibold text-sm focus:outline-none placeholder-[#2a3d55]" />
                      {offersLabor && <label className="flex items-center gap-2 cursor-pointer">
                        <span className="text-fp-muted text-xs">Include Labor</span>
                        <button onClick={() => onUpdateSection(section.id, 'include_labor', !section.include_labor)}
                          className={`w-9 h-5 rounded-full transition-colors relative ${section.include_labor ? 'bg-[#C8622A]' : 'bg-fp-inset'}`}>
                          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${section.include_labor ? 'left-4' : 'left-0.5'}`} />
                        </button>
                      </label>}
                      <button onClick={() => onDuplicateSection(section.id)} className="text-fp-muted hover:text-fp-brand text-xs transition-colors">⧉ Duplicate</button>
                      <button onClick={() => onDeleteSection(section.id)} className="text-fp-muted hover:text-red-400 text-xs transition-colors">✕ Remove</button>
                    </div>
                    <div className="p-4">
                      {BOMTable({ sectionId: section.id, sectionLabel: section.name || 'this section' })}
                      {offersLabor && section.include_labor && (
                        <div className="mt-4 pt-4 border-t border-fp-border">
                          <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-3">Section Labor</p>
                          <div className="lg:hidden space-y-3">
                            {(section.labor_items || []).map((item, idx) => {
                              const draftKey = `s_${section.id}_${idx}`
                              return (
                                <div key={idx} className="rounded-xl border border-fp-border bg-fp-inset p-3 space-y-2">
                                  <input type="text" placeholder="Role" list="labor-roles-list" value={item.role || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'role', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                                  <div className="grid grid-cols-2 gap-2">
                                    <input type="number" placeholder="Qty" value={item.quantity || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'quantity', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                                    <select value={item.unit || 'hr'} onChange={e => onUpdateSectionLabor(section.id, idx, 'unit', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand">
                                      {['hr','day','lot'].map(u => <option key={u}>{u}</option>)}
                                    </select>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div><label className="text-fp-muted text-xs mb-1 block">Your Cost</label><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'your_cost', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" /></div>
                                    <div><label className="text-fp-muted text-xs mb-1 block">Markup %</label><input type="number" placeholder="0" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'markup', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" /></div>
                                    <div><label className="text-fp-muted text-xs mb-1 block">Total</label><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'customer_price', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand font-semibold" /></div>
                                  </div>
                                  <button onClick={() => onRemoveSectionLaborLine(section.id, idx)} className="text-fp-muted hover:text-red-400 text-xs transition-colors">✕ Remove</button>
                                </div>
                              )
                            })}
                          </div>
                          <div className="hidden lg:block overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-fp-border">
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Role</th>
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Qty</th>
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Unit</th>
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Your Cost/hr</th>
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Markup %</th>
                                  <th className="text-fp-muted font-normal text-left py-2 pr-3">Total</th>
                                  <th className="py-2" />
                                </tr>
                              </thead>
                              <tbody>
                                {(section.labor_items || []).map((item, idx) => (
                                  <tr key={idx} className="border-b border-fp-border/30">
                                    <td className="pr-2 py-1"><input type="text" placeholder="Role" list="labor-roles-list" value={item.role || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'role', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1 w-20"><input type="number" placeholder="0" value={item.quantity || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'quantity', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1 w-20"><select value={item.unit || 'hr'} onChange={e => onUpdateSectionLabor(section.id, idx, 'unit', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">{['hr','day','lot'].map(u => <option key={u}>{u}</option>)}</select></td>
                                    <td className="pr-2 py-1 w-28"><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'your_cost', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1 w-24"><input type="number" placeholder="0" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'markup', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                                    <td className="pr-2 py-1 w-28"><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateSectionLabor(section.id, idx, 'customer_price', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand font-semibold" /></td>
                                    <td className="py-1"><button onClick={() => onRemoveSectionLaborLine(section.id, idx)} className="text-fp-muted hover:text-red-400 transition-colors">✕</button></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <button onClick={() => onAddSectionLaborLine(section.id)} className="mt-3 text-xs text-fp-brand hover:text-fp-text transition-colors">+ Add Labor Line</button>
                        </div>
                      )}
                      {/* Section Shipping */}
                      <div className="mt-3 pt-3 border-t border-fp-border/50">
                        {(section._shipping_open || section.shipping_fee != null) ? (
                          <>
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide">Section Shipping</p>
                              <button onClick={() => onUpdateSectionFields(section.id, { _shipping_open: false, shipping_fee: null, shipping_your_cost: null, shipping_description: null, _shipping_markup: undefined })} className="text-fp-muted hover:text-red-400 text-xs transition-colors">Remove</button>
                            </div>
                            <div className="grid grid-cols-4 gap-2">
                              <div className="col-span-2 sm:col-span-1">
                                <p className="text-fp-muted text-xs mb-1">Description</p>
                                <input type="text" value={section.shipping_description || ''} placeholder="Shipping & Handling"
                                  onChange={e => onUpdateSectionFields(section.id, { shipping_description: e.target.value })}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Your Cost</p>
                                <input type="number" min="0" step="0.01" value={section.shipping_your_cost ?? ''}
                                  onChange={e => {
                                    const cost = parseFloat(e.target.value) || 0
                                    const markup = parseFloat(section._shipping_markup ?? defaultMarkup ?? 35)
                                    const price = cost > 0 ? parseFloat((cost * (1 + markup / 100)).toFixed(2)) : null
                                    onUpdateSectionFields(section.id, { shipping_your_cost: e.target.value === '' ? null : parseFloat(e.target.value) || 0, shipping_fee: price })
                                  }}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Markup %</p>
                                <input type="number" min="0" step="0.1"
                                  value={section._shipping_markup ?? (parseFloat(section.shipping_your_cost) > 0 && parseFloat(section.shipping_fee) > 0 ? ((parseFloat(section.shipping_fee) / parseFloat(section.shipping_your_cost) - 1) * 100).toFixed(1) : String(defaultMarkup || 35))}
                                  onChange={e => {
                                    const cost = parseFloat(section.shipping_your_cost) || 0
                                    const markup = parseFloat(e.target.value) || 0
                                    const price = cost > 0 ? parseFloat((cost * (1 + markup / 100)).toFixed(2)) : null
                                    onUpdateSectionFields(section.id, { _shipping_markup: e.target.value, shipping_fee: price })
                                  }}
                                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                              </div>
                              <div>
                                <p className="text-fp-muted text-xs mb-1">Customer Price</p>
                                <input type="number" min="0" step="0.01" value={section.shipping_fee ?? ''}
                                  onChange={e => {
                                    const price = parseFloat(e.target.value) || 0
                                    const cost = parseFloat(section.shipping_your_cost) || 0
                                    const markup = cost > 0 && price > 0 ? String(((price / cost - 1) * 100).toFixed(1)) : (section._shipping_markup ?? String(defaultMarkup || 35))
                                    onUpdateSectionFields(section.id, { shipping_fee: e.target.value === '' ? null : parseFloat(e.target.value) || 0, _shipping_markup: markup })
                                  }}
                                  className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand font-semibold" />
                              </div>
                            </div>
                          </>
                        ) : (
                          <button onClick={() => onUpdateSectionFields(section.id, { _shipping_open: true, _shipping_markup: String(defaultMarkup || 35) })} className="text-fp-muted hover:text-fp-text text-xs transition-colors">+ Add Shipping</button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          })()}

          {/* Labor Section */}
          {offersLabor && <div className="mt-8">
            <h3 className="text-fp-text font-bold text-base mb-3">Labor</h3>
            <datalist id="labor-roles-list">
              {laborRates.map(r => <option key={r.role} value={r.role} />)}
            </datalist>
            {/* Mobile cards */}
            <div className="lg:hidden space-y-3">
              {laborItems.map((item, index) => {
                const draftKey = `m_${index}`
                const iCls = "w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                return (
                  <div key={index} className="rounded-xl border border-fp-border bg-fp-inset p-3 space-y-2">
                    <input type="text" placeholder="e.g. Electrician" list="labor-roles-list" value={item.role} onChange={e => onUpdateLabor(index, 'role', e.target.value)} className={iCls} />
                    <div className="grid grid-cols-2 gap-2">
                      <input type="number" placeholder="Qty" value={item.quantity || ''} onChange={e => onUpdateLabor(index, 'quantity', e.target.value)} className={iCls} />
                      <select value={item.unit || 'hr'} onChange={e => onUpdateLabor(index, 'unit', e.target.value)} className={iCls}>
                        {['hr','day','lot'].map(u => <option key={u}>{u}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div><label className="text-fp-muted text-xs mb-1 block">Your Cost</label><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateLabor(index, 'your_cost', e.target.value)} className={iCls} /></div>
                      <div>
                        <label className="text-fp-muted text-xs mb-1 block">{markupMode === 'markup' ? 'Markup %' : 'GPM %'}</label>
                        {markupMode === 'markup' ? (
                          <input type="number" placeholder="0" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateLabor(index, 'markup', e.target.value)} className={iCls} />
                        ) : (
                          <input type="number" placeholder="0"
                            value={laborGpmDraft[draftKey] !== undefined ? laborGpmDraft[draftKey] : (item.markup != null && item.markup !== '' ? (parseFloat(item.markup) / (100 + parseFloat(item.markup)) * 100).toFixed(1) : '')}
                            onChange={e => setLaborGpmDraft(d => ({ ...d, [draftKey]: e.target.value }))}
                            onBlur={e => { const g = parseFloat(e.target.value); if (!isNaN(g) && g >= 0 && g < 100) onUpdateLabor(index, 'markup', (g / (100 - g) * 100).toFixed(2)); setLaborGpmDraft(d => { const n = { ...d }; delete n[draftKey]; return n }) }}
                            className="w-full bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                        )}
                      </div>
                      <div><label className="text-fp-muted text-xs mb-1 block">Total</label><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateLabor(index, 'customer_price', e.target.value)} className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand font-semibold" /></div>
                    </div>
                    <div className="flex items-center gap-3 pt-1 border-t border-fp-border/50">
                      {editSections.length > 0 && (
                        <select value="" onChange={e => {
                          if (!e.target.value) return
                          const targetId = e.target.value
                          const laborLine = laborItems[index]
                          setEditSections(prev => prev.map(s => s.id === targetId ? { ...s, include_labor: true, labor_items: [...(s.labor_items || []), { ...laborLine }] } : s))
                          setLaborItems(prev => prev.filter((_, i) => i !== index))
                        }} className="bg-fp-card text-fp-muted border border-fp-border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand flex-1">
                          <option value="">→ Move to section</option>
                          {editSections.map(s => <option key={s.id} value={s.id}>{s.name || 'Untitled'}</option>)}
                        </select>
                      )}
                      <button onClick={() => setLaborItems(prev => prev.filter((_, i) => i !== index))} className="text-red-400 hover:text-red-300 text-xs transition-colors ml-auto">✕ Remove</button>
                    </div>
                  </div>
                )
              })}
              <div className="flex items-center justify-between pt-1">
                <button onClick={() => setLaborItems(prev => [...prev, { role: '', quantity: '', unit: 'hr', your_cost: '', markup: defaultMarkup, customer_price: 0 }])}
                  className="w-full text-center py-3 rounded-xl border border-dashed border-fp-border text-[#C8622A] hover:border-[#C8622A]/50 text-sm transition-colors">
                  + Add Labor
                </button>
              </div>
              {laborItems.length > 0 && (
                <div className="flex justify-between text-sm pt-2 border-t border-fp-border">
                  <span className="text-fp-muted font-semibold">Total Labor</span>
                  <span className="text-[#C8622A] font-bold">${laborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              )}
            </div>
            {/* Desktop table */}
            <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-fp-border">
                  {['Role', 'Qty (hrs)', 'Unit', 'Your Cost/hr', markupMode === 'markup' ? 'Markup %' : 'GPM %', 'Total Labor', ''].map(h => (
                    <th key={h} className="text-fp-muted text-left py-2 pr-2 font-normal text-xs">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {laborItems.map((item, index) => {
                  const draftKey = `m_${index}`
                  return (
                  <tr key={index} className="border-b border-fp-border/30">
                    <td className="pr-2 py-1"><input type="text" placeholder="e.g. Electrician" list="labor-roles-list" value={item.role} onChange={e => onUpdateLabor(index, 'role', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                    <td className="pr-2 py-1"><input type="number" placeholder="0" value={item.quantity || ''} onChange={e => onUpdateLabor(index, 'quantity', e.target.value)} className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                    <td className="pr-2 py-1"><select value={item.unit || 'hr'} onChange={e => onUpdateLabor(index, 'unit', e.target.value)} className="bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand">{['hr','day','lot'].map(u => <option key={u}>{u}</option>)}</select></td>
                    <td className="pr-2 py-1"><input type="number" placeholder="0.00" value={item.your_cost || ''} onChange={e => onUpdateLabor(index, 'your_cost', e.target.value)} className="w-20 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" /></td>
                    <td className="pr-2 py-1">
                      {markupMode === 'markup' ? (
                        <input type="number" placeholder="0" min="0" max="999" step="0.1" value={item.markup != null && item.markup !== '' ? parseFloat(item.markup).toFixed(1) : ''} onChange={e => onUpdateLabor(index, 'markup', e.target.value)} className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                      ) : (
                        <input type="number" placeholder="0" min="0" max="99.9" step="0.1"
                          value={laborGpmDraft[draftKey] !== undefined ? laborGpmDraft[draftKey] : (item.markup != null && item.markup !== '' ? (parseFloat(item.markup) / (100 + parseFloat(item.markup)) * 100).toFixed(1) : '')}
                          onChange={e => setLaborGpmDraft(d => ({ ...d, [draftKey]: e.target.value }))}
                          onBlur={e => { const g = parseFloat(e.target.value); if (!isNaN(g) && g >= 0 && g < 100) onUpdateLabor(index, 'markup', (g / (100 - g) * 100).toFixed(2)); setLaborGpmDraft(d => { const n = { ...d }; delete n[draftKey]; return n }) }}
                          className="w-16 bg-fp-inset text-fp-text border border-[#C8622A]/50 rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand" />
                      )}
                    </td>
                    <td className="pr-2 py-1"><input type="number" placeholder="0.00" value={item.customer_price || ''} onChange={e => onUpdateLabor(index, 'customer_price', e.target.value)} className="w-20 bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1 text-xs focus:outline-none focus:border-fp-brand font-semibold" /></td>
                    <td className="py-1">
                      <div className="flex items-center gap-2">
                        <button onClick={() => setLaborItems(prev => prev.filter((_, i) => i !== index))} className="text-fp-muted hover:text-red-400 text-xs">✕</button>
                        {editSections.length > 0 && (
                          <select value="" onChange={e => {
                            if (!e.target.value) return
                            const targetId = e.target.value
                            const laborLine = laborItems[index]
                            setEditSections(prev => prev.map(s => s.id === targetId ? { ...s, include_labor: true, labor_items: [...(s.labor_items || []), { ...laborLine }] } : s))
                            setLaborItems(prev => prev.filter((_, i) => i !== index))
                          }} className="bg-fp-card text-fp-muted hover:text-fp-text border border-fp-border rounded px-2 py-0.5 text-xs focus:outline-none focus:border-fp-brand cursor-pointer">
                            <option value="">→ Section</option>
                            {editSections.map(s => <option key={s.id} value={s.id}>{s.name || 'Untitled'}</option>)}
                          </select>
                        )}
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan="5" className="text-fp-muted pt-3 text-right font-semibold text-xs">Total Labor</td>
                  <td className="text-[#C8622A] pt-3 font-bold pr-2">${laborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
            </div>
            <button onClick={() => setLaborItems(prev => [...prev, { role: '', quantity: '', unit: 'hr', your_cost: '', markup: defaultMarkup, customer_price: 0 }])} className="mt-4 hidden lg:block text-[#C8622A] hover:text-fp-text text-sm transition-colors">+ Add Labor</button>
          </div>}

          {/* Shipping */}
          {canEdit && (
            <div className="mt-4 border border-fp-border rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-fp-text text-sm font-semibold">Shipping</p>
                {shippingOpen && (
                  <button onClick={() => {
                    setShippingOpen(false)
                    setShippingFields({ description: 'Shipping & Handling', cost: '', markup: String(defaultMarkup || 35), price: '' })
                    updateShipping({ shipping_fee: null, shipping_your_cost: null, shipping_description: null })
                  }} className="text-fp-muted hover:text-red-400 text-xs transition-colors">Remove</button>
                )}
              </div>
              {shippingOpen ? (
                <div className="grid grid-cols-4 gap-3">
                  <div className="col-span-4 sm:col-span-1">
                    <p className="text-fp-muted text-xs mb-1">Description</p>
                    <input type="text" value={shippingFields.description}
                      onChange={e => setShippingFields(f => ({ ...f, description: e.target.value }))}
                      onBlur={() => updateShipping({ shipping_description: shippingFields.description || 'Shipping & Handling' })}
                      className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand" />
                  </div>
                  <div>
                    <p className="text-fp-muted text-xs mb-1">Your Cost</p>
                    <input type="number" min="0" step="0.01" value={shippingFields.cost}
                      onChange={e => {
                        const cost = parseFloat(e.target.value) || 0
                        const markup = parseFloat(shippingFields.markup) || (defaultMarkup || 35)
                        const price = cost > 0 ? (cost * (1 + markup / 100)).toFixed(2) : ''
                        setShippingFields(f => ({ ...f, cost: e.target.value, price }))
                      }}
                      onBlur={() => updateShipping({ shipping_your_cost: parseFloat(shippingFields.cost) || null, shipping_fee: parseFloat(shippingFields.price) || null })}
                      className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand" />
                  </div>
                  <div>
                    <p className="text-fp-muted text-xs mb-1">Markup %</p>
                    <input type="number" min="0" step="0.1" value={shippingFields.markup}
                      onChange={e => {
                        const cost = parseFloat(shippingFields.cost) || 0
                        const markup = parseFloat(e.target.value) || 0
                        const price = cost > 0 ? (cost * (1 + markup / 100)).toFixed(2) : ''
                        setShippingFields(f => ({ ...f, markup: e.target.value, price }))
                      }}
                      onBlur={() => updateShipping({ shipping_fee: parseFloat(shippingFields.price) || null })}
                      className="w-full bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand" />
                  </div>
                  <div>
                    <p className="text-fp-muted text-xs mb-1">Customer Price</p>
                    <input type="number" min="0" step="0.01" value={shippingFields.price}
                      onChange={e => {
                        const price = parseFloat(e.target.value) || 0
                        const cost = parseFloat(shippingFields.cost) || 0
                        const markup = cost > 0 && price > 0 ? ((price / cost - 1) * 100).toFixed(1) : shippingFields.markup
                        setShippingFields(f => ({ ...f, price: e.target.value, markup }))
                      }}
                      onBlur={() => updateShipping({ shipping_fee: parseFloat(shippingFields.price) || null, shipping_your_cost: parseFloat(shippingFields.cost) || null })}
                      className="w-full bg-fp-inset text-[#C8622A] border border-fp-border rounded px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand font-semibold" />
                  </div>
                </div>
              ) : (
                <button onClick={() => setShippingOpen(true)} className="text-fp-muted hover:text-fp-text text-xs transition-colors">+ Add Shipping Fee</button>
              )}
            </div>
          )}

          {/* Live running total */}
          <div className="mt-6 border-t border-fp-border pt-4 space-y-2">
            {(() => {
              const liveBOMTotal = editLines.reduce((sum, l) => sum + ((parseFloat(l.customer_price_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
              const liveSecLaborTotal = editSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
              const liveLaborTotal = laborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0) + liveSecLaborTotal
              const liveTaxRate = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
              const liveTaxAmount = liveBOMTotal * (liveTaxRate / 100)
              const liveShipping = (parseFloat(proposal?.shipping_fee) || 0) + editSections.reduce((sum, s) => sum + (parseFloat(s.shipping_fee) || 0), 0)
              const liveGrandTotal = liveBOMTotal + liveLaborTotal + liveTaxAmount + liveShipping
              const liveRevenueForMargin = liveBOMTotal + liveLaborTotal  // exclude tax from margin calc
              const liveBOMCost = editLines.reduce((sum, l) => sum + ((parseFloat(l.your_cost_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
              const liveSecLaborCost = editSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0) : 0), 0)
              const liveLaborCost = laborItems.reduce((sum, l) => sum + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0) + liveSecLaborCost
              const liveTotalCost = liveBOMCost + liveLaborCost
              const liveMargin = liveRevenueForMargin > 0 ? ((liveRevenueForMargin - liveTotalCost) / liveRevenueForMargin * 100).toFixed(1) : '0.0'
              return (
                <>
                  <div className="flex justify-between text-sm"><span className="text-fp-muted">Materials</span><span className="text-fp-text">${liveBOMTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                  <div className="flex justify-between text-sm"><span className="text-fp-muted">Labor</span><span className="text-fp-text">${liveLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                  {liveTaxRate > 0 && <div className="flex justify-between text-sm"><span className="text-fp-muted">Tax ({liveTaxRate}% on materials)</span><span className="text-fp-text">${liveTaxAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
                  {liveShipping > 0 && <div className="flex justify-between text-sm"><span className="text-fp-muted">{proposal?.shipping_description || 'Shipping'}</span><span className="text-fp-text">${liveShipping.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
                  <div className="flex justify-between text-base font-bold border-t border-fp-border pt-2"><span className="text-fp-text">Grand Total</span><span className="text-[#C8622A]">${liveGrandTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                  <div className="flex justify-between text-sm"><span className="text-fp-muted">Gross Margin</span><span className="text-[#C8622A] font-semibold">{liveMargin}%</span></div>
                </>
              )
            })()}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-fp-border mt-4">
            <button onClick={onCancelEditing} className="px-4 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors">Cancel</button>
            <button onClick={onSaveBOM} disabled={saving} className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">{saving ? 'Saving...' : 'Save BOM'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
