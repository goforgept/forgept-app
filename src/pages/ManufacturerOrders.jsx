import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { useProfile } from '../context/ProfileContext'
import { CARRIERS, SHIP_METHODS, guessCarrier, trackingUrl, normalizeTracking, readTracking, newTrackingId, trackingForItem, trackingLabel } from '../lib/tracking'
import { parseSpecUrl, fetchSpecSheetMap } from '../lib/specSheet'
import { savePdf } from '../nativeDownload'

const STATUSES = ['Draft', 'In Production', 'Packed', 'Shipped', 'Delivered']
const STATUS_COLORS = {
  'Draft': 'bg-fp-inset text-fp-muted',
  'In Production': 'bg-yellow-500/20 text-yellow-400',
  'Packed': 'bg-blue-500/20 text-blue-400',
  'Shipped': 'bg-purple-500/20 text-purple-400',
  'Delivered': 'bg-green-500/20 text-green-400',
}

export default function ManufacturerOrders({ isAdmin, featureProposals = true, featureCRM = false }) {
  const { profile } = useProfile()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [expandedOrder, setExpandedOrder] = useState(null)
  const [editingOrder, setEditingOrder] = useState(null)
  const [savingOrder, setSavingOrder] = useState(false)
  const navigate = useNavigate()
  const isMfr = profile?.organizations?.org_type === 'manufacturer'
  const [pdfBusy, setPdfBusy] = useState(null)
  // /orders?open=<id> (from the proposal's "View Order" link) opens that order
  const [searchParams] = useSearchParams()
  const openId = searchParams.get('open')
  useEffect(() => {
    if (!openId || !orders.some(o => o.id === openId)) return
    setExpandedOrder(openId)
    setTimeout(() => document.getElementById(`order-${openId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }, [openId, orders.length])

  // Which tracking number (package) a line item shipped in
  const updateItemTracking = async (orderId, itemId, trackingId) => {
    const { error } = await supabase.from('manufacturer_order_items').update({ tracking_id: trackingId || null }).eq('id', itemId)
    if (error) { alert(`Not saved: ${error.message}`); return }
    setOrders(prev => prev.map(o => o.id !== orderId ? o : {
      ...o, manufacturer_order_items: o.manufacturer_order_items.map(i => i.id === itemId ? { ...i, tracking_id: trackingId || null } : i),
    }))
  }

  useEffect(() => { if (profile?.org_id) fetchOrders() }, [profile?.org_id])

  const fetchOrders = async () => {
    if (!profile?.org_id) { setLoading(false); return }

    const { data } = await supabase
      .from('manufacturer_orders')
      .select('*, manufacturer_order_items(*), proposals(proposal_name, company, client_name, client_email, quote_number, rep_name, rep_email, rep_phone)')
      .eq('org_id', profile.org_id)
      .order('created_at', { ascending: false })

    setOrders(data || [])
    setLoading(false)
  }

  const updateOrderStatus = async (orderId, newStatus) => {
    const updates = { status: newStatus }
    if (newStatus === 'Submitted') updates.submitted_at = new Date().toISOString()
    if (newStatus === 'Shipped') updates.actual_ship_date = new Date().toISOString().split('T')[0]
    await supabase.from('manufacturer_orders').update(updates).eq('id', orderId)
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))
  }

  const updateOrderField = async (orderId, field, value) => {
    await supabase.from('manufacturer_orders').update({ [field]: value }).eq('id', orderId)
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, [field]: value } : o))
  }

  const updateItemReceivedQty = async (itemId, orderId, qty) => {
    await supabase.from('manufacturer_order_items').update({ received_qty: parseFloat(qty) || 0 }).eq('id', itemId)
    // Update order items in state
    setOrders(prev => prev.map(o => {
      if (o.id !== orderId) return o
      const updatedItems = o.manufacturer_order_items.map(i =>
        i.id === itemId ? { ...i, received_qty: parseFloat(qty) || 0 } : i
      )
      // Auto-update status based on received qty
      const allReceived = updatedItems.every(i => (i.received_qty || 0) >= (i.quantity || 0))
      const anyReceived = updatedItems.some(i => (i.received_qty || 0) > 0)
      return { ...o, manufacturer_order_items: updatedItems }
    }))
  }

  // Customer PDF (manufacturers): their logo, color and font like the proposal PDF; no prices
  const downloadOrderPdf = async (order) => {
    setPdfBusy(order.id)
    try {
      let logoUrl = profile?.logo_url || null
      if (logoUrl && !logoUrl.startsWith('http')) {
        const { getR2Url, BUCKETS } = await import('../r2')
        logoUrl = await getR2Url(logoUrl, 60 * 60, BUCKETS.ASSETS).catch(() => null)
      }
      const [{ buildOrderPdf }, specMap] = await Promise.all([
        import('../lib/orderPdf'),
        fetchSpecSheetMap(profile.org_id, (order.manufacturer_order_items || []).map(i => i.part_number_sku)),
      ])
      const doc = await buildOrderPdf({
        order, proposal: order.proposals, specMap,
        brand: {
          companyName: profile?.company_name || profile?.organizations?.name || '',
          logoUrl, primaryColor: profile?.primary_color,
          font: profile?.organizations?.doc_font || 'helvetica',
          colorHeaders: profile?.organizations?.pdf_color_headers !== false,
        },
      })
      await savePdf(doc, `Order ${order.order_number || ''}${order.proposals?.company ? ` - ${order.proposals.company}` : ''}.pdf`)
    } catch (err) { alert(`Couldn't make the PDF: ${err.message}`) }
    setPdfBusy(null)
  }

  const saveCustomerNotes = async (order, value) => {
    if ((order.customer_notes || '') === value) return
    const { error } = await supabase.from('manufacturer_orders').update({ customer_notes: value || null }).eq('id', order.id)
    if (error) { alert(`Notes not saved: ${error.message}`); return }
    setOrders(prev => prev.map(o => o.id === order.id ? { ...o, customer_notes: value || null } : o))
  }

  const filtered = orders
    .filter(o => statusFilter === 'All' || o.status === statusFilter)
    .filter(o => {
      if (!search) return true
      const s = search.toLowerCase()
      return o.order_number?.toLowerCase().includes(s) ||
        o.vendor_name?.toLowerCase().includes(s) ||
        o.proposals?.proposal_name?.toLowerCase().includes(s) ||
        o.proposals?.company?.toLowerCase().includes(s)
    })

  const totalValue = filtered.reduce((sum, o) => sum + (o.total_cost || 0), 0)
  const inFlight = filtered.filter(o => ['Submitted', 'In Production', 'Shipped'].includes(o.status)).length
  const receivedCount = filtered.filter(o => o.status === 'Delivered').length

  const inputClass = "bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-fp-brand"

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} />
      <div className="flex-1 p-6 min-w-0">

        <div className="flex justify-between items-center mb-6">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">Manufacturer Orders</h2>
            <p className="text-fp-muted text-sm mt-0.5">Fulfill and ship orders on won deals</p>
          </div>
        </div>

        {/* Summary stats */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Total Order Value</p>
            <p className="text-fp-text text-xl font-bold">${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
          </div>
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">In Flight</p>
            <p className="text-yellow-400 text-xl font-bold">{inFlight}</p>
          </div>
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Delivered</p>
            <p className="text-green-400 text-xl font-bold">{receivedCount}</p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex gap-3 mb-4">
          <input type="text" placeholder="Search orders, vendors, proposals..."
            value={search} onChange={e => setSearch(e.target.value)}
            className="flex-1 bg-fp-card text-fp-text border border-fp-border rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]" />
          <div className="flex gap-2">
            {['All', ...STATUSES].map(s => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${statusFilter === s ? 'bg-fp-brand text-white' : 'bg-fp-card text-fp-muted hover:text-fp-text'}`}>
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Orders list */}
        {loading ? <p className="text-fp-muted">Loading...</p> :
         filtered.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-fp-muted text-lg mb-2">No orders yet</p>
            <p className="text-fp-muted text-sm">Convert a Won proposal to a fulfillment order from the proposal detail page.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(order => {
              const isExpanded = expandedOrder === order.id
              const items = order.manufacturer_order_items || []
              const receivedAll = items.length > 0 && items.every(i => (i.received_qty || 0) >= (i.quantity || 0))
              const receivedSome = items.some(i => (i.received_qty || 0) > 0)

              return (
                <div key={order.id} id={`order-${order.id}`} className="bg-fp-card rounded-xl overflow-hidden">
                  {/* Order header */}
                  <div className="p-5 cursor-pointer hover:bg-fp-hover transition-colors"
                    onClick={() => setExpandedOrder(isExpanded ? null : order.id)}>
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-3 mb-1">
                          <p className="text-fp-text font-bold">{order.order_number}</p>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_COLORS[order.status]}`}>
                            {order.status}
                          </span>
                        </div>
                        <p className="text-fp-muted text-sm">{order.vendor_name} · {order.proposals?.proposal_name}</p>
                        <p className="text-fp-muted text-xs mt-0.5">{order.proposals?.company}{order.proposals?.client_name ? ` · ${order.proposals.client_name}` : ''}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-fp-text font-bold">${(order.total_cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
                        <p className="text-fp-muted text-xs mt-0.5">{items.length} item{items.length !== 1 ? 's' : ''}</p>
                        {order.expected_ship_date && (
                          <p className="text-fp-muted text-xs">Ships {order.expected_ship_date}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="border-t border-fp-border p-5 space-y-4">
                      {/* Status controls */}
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-fp-muted text-xs">Status:</span>
                        {STATUSES.map(s => (
                          <button key={s} onClick={() => updateOrderStatus(order.id, s)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${order.status === s ? 'bg-fp-brand text-white' : 'bg-fp-inset text-fp-muted hover:text-fp-text'}`}>
                            {s}
                          </button>
                        ))}
                        {isMfr && (
                          <button onClick={() => downloadOrderPdf(order)} disabled={pdfBusy === order.id}
                            title="Customer copy: your logo and colors, tracking links, no prices"
                            className="ml-auto bg-fp-inset text-fp-text px-3 py-1 rounded-lg text-xs font-semibold hover:bg-fp-hover transition-colors disabled:opacity-50">
                            {pdfBusy === order.id ? 'Making PDF…' : '↓ PDF'}
                          </button>
                        )}
                      </div>

                      {/* Fulfillment details */}
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-fp-muted text-xs mb-1 block">Ship-To Address</label>
                          <input type="text" defaultValue={order.ship_to_address || ''}
                            onBlur={e => updateOrderField(order.id, 'ship_to_address', e.target.value)}
                            placeholder="123 Main St, Nashville, TN"
                            className={inputClass + ' w-full'} />
                        </div>
                        <div>
                          <label className="text-fp-muted text-xs mb-1 block"
                            title={isMfr ? 'What the customer asked for. How each item actually shipped is in Tracking below.' : undefined}>
                            {isMfr ? 'Requested Shipping' : 'Shipping Method'}
                          </label>
                          <select defaultValue={order.shipping_method || ''}
                            onBlur={e => updateOrderField(order.id, 'shipping_method', e.target.value)}
                            className={inputClass + ' w-full'}>
                            <option value="">— Select —</option>
                            {SHIP_METHODS.map(m => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-fp-muted text-xs mb-1 block">Expected Ship Date</label>
                          <input type="date" defaultValue={order.expected_ship_date || ''}
                            onBlur={e => updateOrderField(order.id, 'expected_ship_date', e.target.value)}
                            className={inputClass + ' w-full'} />
                        </div>
                      </div>
                      <TrackingEditor order={order} inputClass={inputClass}
                        onSaved={(fields) => setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...fields } : o))} />
                      <div>
                        <label className="text-fp-muted text-xs mb-1 block">Notes</label>
                        <input type="text" defaultValue={order.notes || ''}
                          onBlur={e => updateOrderField(order.id, 'notes', e.target.value)}
                          placeholder="Internal fulfillment notes..."
                          className={inputClass + ' w-full'} />
                      </div>
                      {isMfr && (
                        <div>
                          <label htmlFor={`customer-notes-${order.id}`} className="text-fp-muted text-xs mb-1 block">Notes to customer <span className="text-fp-muted/70">(printed on the order PDF)</span></label>
                          <textarea id={`customer-notes-${order.id}`} rows={3} defaultValue={order.customer_notes || ''} maxLength={2000}
                            onBlur={e => saveCustomerNotes(order, e.target.value.trim())}
                            placeholder="e.g. Ships in 2 boxes. Please inspect on delivery and report damage within 48 hours."
                            className={inputClass + ' w-full'} />
                        </div>
                      )}

                      {/* Line items with receiving */}
                      <div>
                        <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Line Items & Receiving</p>
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-fp-border">
                              <th className="text-fp-muted text-left py-2 text-xs font-normal">Item</th>
                              <th className="text-fp-muted text-left py-2 text-xs font-normal">Part #</th>
                              <th className="text-fp-muted text-right py-2 text-xs font-normal">Ordered</th>
                              <th className="text-fp-muted text-right py-2 text-xs font-normal">Received</th>
                              {readTracking(order).length > 0 && <th className="text-fp-muted text-left py-2 pl-3 text-xs font-normal">Shipped via</th>}
                              <th className="text-fp-muted text-right py-2 text-xs font-normal">Cost</th>
                              <th className="text-fp-muted text-center py-2 text-xs font-normal">Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {items.map(item => {
                              const pct = item.quantity > 0 ? Math.min(100, Math.round(((item.received_qty || 0) / item.quantity) * 100)) : 0
                              const itemStatus = pct >= 100 ? 'Received' : pct > 0 ? 'Partial' : 'Pending'
                              return (
                                <tr key={item.id} className="border-b border-fp-border/50">
                                  <td className="text-fp-text py-2 pr-4">{item.item_name}</td>
                                  <td className="text-fp-muted py-2 pr-4 text-xs">{item.part_number_sku || '—'}</td>
                                  <td className="text-fp-text py-2 pr-4 text-right">{item.quantity} {item.unit}</td>
                                  <td className="py-2 pr-4 text-right">
                                    <input type="number" value={item.received_qty || 0}
                                      onChange={e => updateItemReceivedQty(item.id, order.id, e.target.value)}
                                      min={0} max={item.quantity}
                                      className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-0.5 text-xs text-right focus:outline-none focus:border-fp-brand" />
                                  </td>
                                  {readTracking(order).length > 0 && (() => {
                                    const t = trackingForItem(order, item)
                                    const href = t && trackingUrl(t)
                                    return (
                                      <td className="py-2 pl-3 pr-2">
                                        <div className="flex items-center gap-2">
                                          <select aria-label="Shipped via" value={t?.id || ''} onChange={e => updateItemTracking(order.id, item.id, e.target.value)}
                                            className="bg-fp-inset text-fp-text border border-fp-border rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-fp-brand max-w-[170px]">
                                            <option value="">—</option>
                                            {readTracking(order).map(tr => <option key={tr.id} value={tr.id}>{trackingLabel(tr)}</option>)}
                                          </select>
                                          {href && <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline text-xs">↗</a>}
                                        </div>
                                      </td>
                                    )
                                  })()}
                                  <td className="text-fp-muted py-2 text-right text-xs">${(item.total_cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                                  <td className="py-2 text-center">
                                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                                      itemStatus === 'Received' ? 'bg-green-500/20 text-green-400' :
                                      itemStatus === 'Partial' ? 'bg-yellow-500/20 text-yellow-400' :
                                      'bg-fp-inset text-fp-muted'
                                    }`}>{itemStatus}</span>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                        {receivedAll && order.status !== 'Delivered' && (
                          <div className="mt-3 flex items-center gap-3 bg-green-500/10 border border-green-500/20 rounded-lg px-4 py-2">
                            <span className="text-green-400 text-sm">✓ All items delivered</span>
                            <button onClick={() => updateOrderStatus(order.id, 'Delivered')}
                              className="bg-green-600 text-fp-text px-3 py-1 rounded-lg text-xs font-semibold hover:bg-green-700 transition-colors">
                              Mark Order Delivered
                            </button>
                          </div>
                        )}
                      </div>

                      {order.submitted_at && (
                        <p className="text-fp-muted text-xs">Submitted {new Date(order.submitted_at).toLocaleDateString()}</p>
                      )}
                      <button onClick={() => navigate(`/proposal/${order.proposal_id}`)}
                        className="text-[#C8622A] text-xs hover:text-fp-text transition-colors">
                        → View Proposal
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// Several tracking numbers per order, each a link to the carrier's tracking page.
// Saved to tracking_numbers (list); the first one is also kept in the old tracking_number field.
function TrackingEditor({ order, inputClass, onSaved }) {
  const [rows, setRows] = useState(() => readTracking(order))
  const [note, setNote] = useState(null)

  const save = async (next) => {
    const list = normalizeTracking(next)
    const fields = { tracking_numbers: list, tracking_number: list[0]?.number || null }
    const { error } = await supabase.from('manufacturer_orders').update(fields).eq('id', order.id)
    if (error) {
      // Database not updated yet: keep the first number in the old field so nothing is lost
      const { error: e2 } = await supabase.from('manufacturer_orders').update({ tracking_number: fields.tracking_number }).eq('id', order.id)
      setNote(e2 ? `Not saved: ${e2.message}` : list.length > 1 ? 'Only the first tracking number was saved — more need a quick database update.' : null)
      if (!e2) onSaved({ tracking_number: fields.tracking_number })
      return
    }
    setNote(null)
    onSaved(fields)
  }

  const update = (i, patch, commit = false) => {
    const next = rows.map((r, j) => j === i ? { ...r, ...patch } : r)
    setRows(next)
    if (commit) save(next)
  }
  const remove = (i) => { const next = rows.filter((_, j) => j !== i); setRows(next); save(next) }
  const add = () => setRows(prev => [...prev, { id: newTrackingId(), carrier: guessCarrier('', order.shipping_method) === 'Other' ? 'UPS' : guessCarrier('', order.shipping_method), number: '' }])

  return (
    <div>
      <label className="text-fp-muted text-xs mb-1 block">Tracking</label>
      <div className="space-y-2">
        {rows.map((r, i) => {
          const href = trackingUrl(r)
          const urlErr = r.carrier === 'Other' && r.url ? parseSpecUrl(r.url).error : null
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select aria-label="Carrier" value={r.carrier} onChange={e => update(i, { carrier: e.target.value }, true)} className={inputClass + ' w-28'}>
                {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="text" aria-label="Tracking number" value={r.number} placeholder="Tracking #"
                onChange={e => update(i, { number: e.target.value })}
                onBlur={e => {
                  // Pasted a number into a blank row? Pick the carrier from its format
                  const guess = guessCarrier(e.target.value, order.shipping_method)
                  const patch = (!readTracking(order)[i] && guess !== 'Other') ? { carrier: guess } : {}
                  update(i, patch, true)
                }}
                className={inputClass + ' flex-1 min-w-[160px]'} />
              {r.carrier === 'Other' && (
                <input type="url" aria-label="Tracking link" value={r.url || ''} placeholder="Tracking link (optional)"
                  onChange={e => update(i, { url: e.target.value })} onBlur={() => update(i, {}, true)}
                  className={inputClass + ` flex-1 min-w-[180px] ${urlErr ? 'border-red-400' : ''}`} />
              )}
              {href
                ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline text-xs whitespace-nowrap">Track ↗</a>
                : <span className="text-fp-muted text-xs w-12" />}
              <button onClick={() => remove(i)} className="text-fp-muted hover:text-red-400 text-xs" aria-label="Remove tracking number">✕</button>
              {urlErr && <p className="text-red-400 text-xs w-full">{urlErr}</p>}
            </div>
          )
        })}
      </div>
      <button onClick={add} className="mt-2 text-fp-brand hover:text-fp-text text-xs">+ Add tracking number</button>
      {note && <p className="text-yellow-500 text-xs mt-1">{note}</p>}
    </div>
  )
}
