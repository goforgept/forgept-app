import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { PDF_LINK_RGB } from './specSheet'

// Clean quote layout material tables, for PDFs built outside ProposalDetail (the signed copy).
// Mirrors the Clean tables in ProposalDetail.generatePDFDoc: Qty first, one Item cell with the bold
// Part # (blue + clickable when it has a spec sheet) over the item name and a smaller description,
// money right-aligned, slim brand-color header.

const STACK_FS = 9, DESC_FS = 8, DESC_GAP = 0.6

export function cleanItemCell(item) {
  const part = String(item.part_number_sku || '').trim()
  const name = String(item.item_name || '').trim()
  let desc = String(item.description || '').trim()
  if (desc.toLowerCase() === name.toLowerCase()) desc = ''
  return { content: [part, name, desc].filter(Boolean).join('\n') || '—', stackPart: part, stackName: name, stackDesc: desc, partUrl: part ? (item.spec_sheet_url || null) : null }
}

// Keep multi-word headers ("Dealer Price") on one line so the header bar stays slim
export const oneLineHead = (head) => head.map(row => row.map(t => typeof t === 'string' ? t.replace(/ /g, ' ') : t))

export function makeCleanTable(doc, { font = 'helvetica', strong, strongTxt, grey, moneyEnd }) {
  const lineH = (fs) => fs * doc.getLineHeightFactor() / doc.internal.scaleFactor
  const measureStack = (r, w) => {
    doc.setFontSize(STACK_FS)
    doc.setFont(font, 'bold'); const part = r.stackPart ? doc.splitTextToSize(r.stackPart, w) : []
    doc.setFont(font, 'normal'); const name = r.stackName ? doc.splitTextToSize(r.stackName, w) : []
    doc.setFontSize(DESC_FS); const desc = r.stackDesc ? doc.splitTextToSize(r.stackDesc, w) : []
    const lh = lineH(STACK_FS), dlh = lineH(DESC_FS)
    const height = Math.max(1, part.length + name.length) * lh + (desc.length ? DESC_GAP + desc.length * dlh : 0)
    return { part, name, desc, lh, dlh, height }
  }

  const styles = {
    theme: 'plain',
    headStyles: { fillColor: strong, textColor: strongTxt, fontStyle: 'normal', fontSize: 10 },
    footStyles: { fillColor: grey, textColor: [30, 30, 30], fontStyle: 'bold' },
    styles: { font, fontSize: 9, textColor: [40, 40, 40], valign: 'top', cellPadding: { top: 3, bottom: 3, left: 2.5, right: 2.5 }, lineColor: [225, 225, 225], lineWidth: { bottom: 0.2 } },
    columnStyles: { 0: { cellWidth: 14 } },
    margin: { left: 14, right: 14, bottom: 18 },
    rowPageBreak: 'avoid',
    showFoot: 'lastPage',
    didParseCell: (d) => {
      const i = d.column.index
      if (i === 0) d.cell.styles.halign = 'center'
      else if (i >= 2 && i < moneyEnd) d.cell.styles.halign = 'right'
    },
    willDrawCell: (d) => { if (d.section === 'body' && d.cell.raw?.stackPart !== undefined) d.cell.text = [] },
    didDrawCell: (d) => {
      const r = d.section === 'body' && d.cell.raw
      if (!r || r.stackPart === undefined) return
      const c = d.cell
      const x = c.x + c.padding('left'), w = c.width - c.padding('left') - c.padding('right')
      const m = measureStack(r, w)
      let ty = c.y + c.padding('top')
      if (!r.stackPart && !r.stackName && !r.stackDesc) { doc.setFont(font, 'normal'); doc.setFontSize(STACK_FS); doc.setTextColor(40, 40, 40); doc.text('—', x, ty, { baseline: 'top' }); return }
      doc.setFontSize(STACK_FS)
      if (m.part.length) {
        doc.setFont(font, 'bold')
        if (r.partUrl) doc.setTextColor(PDF_LINK_RGB[0], PDF_LINK_RGB[1], PDF_LINK_RGB[2]); else doc.setTextColor(30, 30, 30)
        for (const ln of m.part) {
          doc.text(ln, x, ty, { baseline: 'top' })
          if (r.partUrl) doc.link(x, ty, doc.getTextWidth(ln), m.lh, { url: r.partUrl })
          ty += m.lh
        }
      }
      if (m.name.length) {
        doc.setFont(font, 'normal'); doc.setTextColor(60, 60, 60)
        for (const ln of m.name) { doc.text(ln, x, ty, { baseline: 'top' }); ty += m.lh }
      }
      if (m.desc.length) {
        ty += DESC_GAP
        doc.setFont(font, 'normal'); doc.setFontSize(DESC_FS); doc.setTextColor(115, 115, 115)
        for (const ln of m.desc) { doc.text(ln, x, ty, { baseline: 'top' }); ty += m.dlh }
      }
    },
  }

  // A layout pass on a scratch page fixes the column widths, then each item row gets the height its
  // stacked text needs at those widths
  const draw = (opts) => {
    const probe = new jsPDF()
    autoTable(probe, { ...opts, startY: 10, willDrawCell: undefined, didDrawCell: undefined })
    const widths = probe.lastAutoTable.columns.map(c => c.width)
    const columnStyles = {}
    widths.forEach((w, i) => { columnStyles[i] = { ...(opts.columnStyles?.[i] || {}), cellWidth: w } })
    autoTable(doc, {
      ...opts, columnStyles,
      didParseCell: (d) => {
        opts.didParseCell?.(d)
        const r = d.section === 'body' && d.cell.raw
        if (!r || r.stackPart === undefined) return
        const pad = d.cell.styles.cellPadding
        const w = widths[d.column.index] - (pad?.left ?? 2.5) - (pad?.right ?? 2.5)
        d.cell.styles.minCellHeight = measureStack(r, w).height + (pad?.top ?? 3) + (pad?.bottom ?? 3)
        d.cell.text = ['']
      },
    })
  }

  return { styles, draw }
}
