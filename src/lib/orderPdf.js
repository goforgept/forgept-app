// Customer-facing order PDF (manufacturers): the company's own logo, brand color and font, like the proposal PDF.
// No prices. Tracking numbers and spec-sheet part numbers are clickable.
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { readTracking, trackingUrl, trackingForItem } from './tracking'
import { pdfPartCell, pdfLinkHook, specUrlFor } from './specSheet'

const hexToRgb = (hex) => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '')
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [15, 28, 46]
}

const loadImage = (src) => new Promise(resolve => {
  if (!src) return resolve(null)
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src
  img.onload = () => resolve(img.naturalWidth > 0 ? img : null); img.onerror = () => resolve(null)
})

const fmtDate = (d) => {
  if (!d) return ''
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`) : new Date(d)
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString()
}

/**
 * @param order      manufacturer_orders row (with manufacturer_order_items)
 * @param proposal   { proposal_name, quote_number, company, client_name, client_email, rep_name, rep_email, rep_phone } | null
 * @param brand      { companyName, logoUrl, primaryColor, font, colorHeaders }
 * @param specMap    Map from fetchSpecSheetMap (optional)
 */
export async function buildOrderPdf({ order, proposal, brand, specMap }) {
  const doc = new jsPDF()
  const font = brand.font || 'helvetica'
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const primary = hexToRgb(brand.primaryColor || '#0F1C2E')
  const hdrFill = brand.colorHeaders === false ? [225, 225, 225] : primary
  const hdrText = brand.colorHeaders === false ? [30, 30, 30] : [255, 255, 255]
  const shipped = ['Shipped', 'Delivered'].includes(order.status)
  const title = shipped ? 'SHIPPING CONFIRMATION' : 'ORDER CONFIRMATION'

  // Header band: logo (or company name) left, title + order # right
  const hdrH = 40
  doc.setFillColor(primary[0], primary[1], primary[2]); doc.rect(0, 0, pageWidth, hdrH, 'F')
  const logo = await loadImage(brand.logoUrl)
  if (logo) {
    const r = Math.min(50 / logo.naturalWidth, 26 / logo.naturalHeight)
    const w = logo.naturalWidth * r, h = logo.naturalHeight * r
    try { doc.addImage(logo, 'PNG', 14, 8 + (26 - h) / 2, w, h) } catch { /* unsupported image → name below */ }
  } else {
    doc.setTextColor(255, 255, 255); doc.setFontSize(18); doc.setFont(font, 'bold')
    doc.text(brand.companyName || '', 14, hdrH / 2 + 3)
  }
  doc.setTextColor(255, 255, 255); doc.setFontSize(15); doc.setFont(font, 'bold')
  doc.text(title, pageWidth - 14, hdrH / 2 - 4, { align: 'right' })
  doc.setFontSize(10); doc.setFont(font, 'normal')
  doc.text(`Order ${order.order_number || ''}`, pageWidth - 14, hdrH / 2 + 6, { align: 'right' })

  // Details: two columns of label / value
  let y = hdrH + 12
  const label = (t, x, yy) => { doc.setFontSize(8); doc.setFont(font, 'bold'); doc.setTextColor(primary[0], primary[1], primary[2]); doc.text(t.toUpperCase(), x, yy) }
  const value = (lines, x, yy, w) => {
    doc.setFontSize(9.5); doc.setFont(font, 'normal'); doc.setTextColor(40, 40, 40)
    const out = doc.splitTextToSize(lines.filter(Boolean).join('\n') || '—', w)
    doc.text(out, x, yy); return out.length * 4.6
  }
  const colW = (pageWidth - 28) / 2 - 6
  const left = 14, right = pageWidth / 2 + 4

  label('Customer', left, y)
  const hL = value([proposal?.company, proposal?.client_name, proposal?.client_email], left, y + 5, colW)
  label('Ship to', right, y)
  const hR = value([order.ship_to_address], right, y + 5, colW)
  y += 5 + Math.max(hL, hR) + 5

  // Once there are tracking numbers they show how it actually shipped, so the requested method is left off
  const tracking = readTracking(order)
  const details = [
    ['Order date', fmtDate(order.created_at)],
    ['Project', proposal?.proposal_name],
    ['Quote #', proposal?.quote_number],
    ['Status', order.status],
    ['Requested shipping', tracking.length ? null : order.shipping_method],
    [shipped ? 'Ship date' : 'Expected ship date', fmtDate(shipped ? (order.actual_ship_date || order.expected_ship_date) : order.expected_ship_date)],
  ].filter(([, v]) => v)
  details.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? left : right
    const yy = y + Math.floor(i / 2) * 10
    label(k, x, yy); value([String(v)], x, yy + 4.5, colW)
  })
  y += Math.ceil(details.length / 2) * 10 + 4

  // Tracking
  if (tracking.length) {
    doc.setDrawColor(220, 220, 220); doc.line(14, y, pageWidth - 14, y); y += 7
    label('Tracking', left, y); y += 5
    doc.setFontSize(9.5)
    for (const t of tracking) {
      const href = trackingUrl(t)
      doc.setFont(font, 'bold'); doc.setTextColor(40, 40, 40)
      doc.text(`${t.carrier}:`, left, y)
      const x = left + doc.getTextWidth(`${t.carrier}: `) + 1
      doc.setFont(font, 'normal')
      if (href) { doc.setTextColor(37, 99, 235); doc.textWithLink(t.number, x, y, { url: href }) }
      else { doc.setTextColor(40, 40, 40); doc.text(t.number, x, y) }
      y += 5.5
      if (y > pageHeight - 30) { doc.addPage(); y = 20 }
    }
    y += 2
  }

  // Items (no prices). "Shipped" column once anything has shipped.
  const items = order.manufacturer_order_items || []
  const anyShipped = items.some(i => (Number(i.received_qty) || 0) > 0)
  // Per-item carrier/tracking when items ship separately (e.g. some UPS, some FedEx)
  const anyItemTracking = items.some(i => trackingForItem(order, i))
  const head = [['Item', 'Part #', 'Ordered', ...(anyShipped ? ['Shipped'] : []), ...(anyItemTracking ? ['Tracking'] : [])]]
  const body = items.map(i => {
    const t = trackingForItem(order, i)
    return [
      i.item_name || '',
      pdfPartCell(i.part_number_sku || '—', i.part_number_sku ? specUrlFor(specMap, i.part_number_sku) : null),
      `${i.quantity ?? ''} ${i.unit || ''}`.trim(),
      ...(anyShipped ? [String(Number(i.received_qty) || 0)] : []),
      ...(anyItemTracking ? [t ? pdfPartCell(`${t.carrier} ${t.number}`, trackingUrl(t)) : '—'] : []),
    ]
  })
  if (items.length) {
    autoTable(doc, {
      startY: y + 2, head, body,
      theme: brand.colorHeaders === false ? 'plain' : 'striped',
      headStyles: { fillColor: hdrFill, textColor: hdrText }, styles: { fontSize: 9, font },
      alternateRowStyles: { fillColor: [245, 245, 245] },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
      didParseCell: (d) => { if (d.section === 'head' && d.column.index >= 2) d.cell.styles.halign = 'right' },
      didDrawCell: pdfLinkHook(doc),
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // Notes to customer
  const notes = String(order.customer_notes || '').trim()
  if (notes) {
    if (y > pageHeight - 40) { doc.addPage(); y = 20 }
    label('Notes', left, y); y += 5
    doc.setFontSize(9.5); doc.setFont(font, 'normal'); doc.setTextColor(40, 40, 40)
    const lines = doc.splitTextToSize(notes, pageWidth - 28)
    for (const line of lines) {
      if (y > pageHeight - 20) { doc.addPage(); y = 20 }
      doc.text(line, left, y); y += 4.6
    }
    y += 4
  }

  // Footer: who to contact
  const contact = [proposal?.rep_name, proposal?.rep_email, proposal?.rep_phone].filter(Boolean).join(' · ')
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFontSize(8); doc.setFont(font, 'normal'); doc.setTextColor(130, 130, 130)
    const left = [brand.companyName, contact ? `Questions? ${contact}` : ''].filter(Boolean).join('  ·  ')
    doc.text(left, 14, pageHeight - 10)
    if (pages > 1) doc.text(`Page ${p} of ${pages}`, pageWidth - 14, pageHeight - 10, { align: 'right' })
  }
  return doc
}
