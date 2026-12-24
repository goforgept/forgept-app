import { useEffect, useState } from 'react'
import { savePdf } from '../nativeDownload'
import { useParams } from 'react-router-dom'
import { publicLink } from '../lib/publicLink'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { RichTextDisplay, htmlToPlain, renderHtmlToPdf } from '../components/proposal/RichTextEditor'
import { safeSpecUrl, pdfPartCell, pdfLinkHook } from '../lib/specSheet'
import { makeCleanTable, cleanItemCell, oneLineHead } from '../lib/pdfCleanTable'

export default function SignProposal() {
  const { token } = useParams()
  const [proposal, setProposal] = useState(null)
  const [lineItems, setLineItems] = useState([])
  const [partnerPricing, setPartnerPricing] = useState(null)  // manufacturer partner quotes: { tier_name, deal_reg_number, deal_reg_points }
  const [quoteInfo, setQuoteInfo] = useState(null)  // Clean layout only: quote #, contract #, expiry, sales rep
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [signerName, setSignerName] = useState('')
  const [signing, setSigning] = useState(false)
  const [signed, setSigned] = useState(false)
  const [terms, setTerms] = useState('')
  const [orgProfile, setOrgProfile] = useState(null)
  const [signedAt, setSignedAt] = useState(null)
  const [slaContracts, setSlaContracts] = useState([])
  const [monitoringContracts, setMonitoringContracts] = useState([])
  const [sections, setSections] = useState([])
  const [proposalLocations, setProposalLocations] = useState([])
  const [slaAccepted, setSlaAccepted] = useState([])
  const [monitoringAccepted, setMonitoringAccepted] = useState([])

  useEffect(() => { fetchProposal() }, [token])

  const fetchProposal = async () => {
    if (!token) { setError('Invalid signing link.'); setLoading(false); return }

    // Loaded through the server, which checks the signing link
    const { ok, data: res } = await publicLink('sign_load', token)
    const data = res?.proposal
    if (!ok || !data) { setError(res?.error || 'This signing link is invalid or has expired.'); setLoading(false); return }

    if (data.signature_name && data.signature_at) {
      setSigned(true); setSignedAt(data.signature_at); setSignerName(data.signature_name)
    }

    setProposal(data)
    const slaArr = (data?.sla_contracts?.length > 0) ? data.sla_contracts : (data?.sla_contract ? [data.sla_contract] : [])
    const monArr = (data?.monitoring_contracts?.length > 0) ? data.monitoring_contracts : (data?.monitoring_contract ? [data.monitoring_contract] : [])
    setSlaContracts(slaArr)
    setMonitoringContracts(monArr)
    const savedAcc = data.contract_acceptance || {}
    setSlaAccepted(slaArr.map((_, i) => savedAcc.sla ? savedAcc.sla[i] !== false : true))
    setMonitoringAccepted(monArr.map((_, i) => savedAcc.monitoring ? savedAcc.monitoring[i] !== false : true))

    setLineItems(res.items || [])
    setPartnerPricing(res.partnerPricing || null)
    setQuoteInfo(res.quoteInfo || null)
    setSections(res.sections || [])
    setProposalLocations(res.locations || [])

    const orgProf = res.orgProfile || {}
    const effectiveTermsText = data.show_terms !== false ? (data.terms_text || orgProf.terms_and_conditions || '') : ''
    if (effectiveTermsText) setTerms(effectiveTermsText)
    setOrgProfile({ ...orgProf, warranty_templates: orgProf.warranty_templates || [] })
    setLoading(false)
  }

  const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
    return result ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)] : [15, 28, 46]
  }

  const generateSignedPDF = async (name, timestamp, items, prop, orgProf, sectionData, contractAcceptance = {}) => {
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()
    const primaryRgb = hexToRgb(orgProf?.primary_color || '#0F1C2E')
    // Quote Layout (Settings → Proposals): 'clean' mirrors the Clean quote PDF; anything else is the classic layout
    const isClean = orgProf?.pdf_header_style === 'clean'
    const F = isClean && ['helvetica', 'times', 'courier'].includes(orgProf?.doc_font) ? orgProf.doc_font : 'helvetica'
    const colorBands = orgProf?.pdf_color_headers !== false
    const rgbLum = (c) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const brandIsLight = rgbLum(primaryRgb) > 0.4
    const STRONG = colorBands ? primaryRgb : [236, 236, 236]
    const STRONG_TXT = colorBands ? (brandIsLight ? [30, 30, 30] : [255, 255, 255]) : [60, 60, 60]
    const GREY = colorBands ? primaryRgb.map(v => Math.round(255 - (255 - v) * 0.12)) : [236, 236, 236]
    const TITLE = colorBands && !brandIsLight ? primaryRgb : [30, 30, 30]
    const HEAD = isClean ? [20, 20, 20] : primaryRgb
    const RULE = isClean ? [210, 210, 210] : primaryRgb
    const barFill = isClean ? STRONG : primaryRgb
    const barText = isClean ? STRONG_TXT : [255, 255, 255]
    const qi = quoteInfo || {}

    // Materials
    const mTotal = items.reduce((sum, i) => sum + (i.customer_price_total || 0), 0)
    const lTotal = (prop.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const secLaborTotal = sectionData.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
    const allLaborTotal = lTotal + secLaborTotal
    const taxRate = (!prop.tax_exempt && prop.tax_rate) ? parseFloat(prop.tax_rate) : 0
    const taxAmt = Math.round(mTotal * (taxRate / 100) * 100) / 100
    const signShippingFee = parseFloat(prop?.shipping_fee) || 0
    const signSectionShipping = sectionData.reduce((sum, s) => sum + (parseFloat(s.shipping_fee) || 0), 0)
    const totalShipping = signShippingFee + signSectionShipping
    const grandTotal = mTotal + allLaborTotal + taxAmt + totalShipping

    let yPos = 85
    if (isClean) {
      const fmtUsd = (v) => `$${(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      // Logo (or company name) top-left, company address under it
      let leftBottom = 24, drewLogo = false
      if (orgProf?.logo_url) {
        try {
          const img = new Image(); img.crossOrigin = 'anonymous'; img.src = orgProf.logo_url
          await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
          if (img.naturalWidth > 0) {
            const ratio = Math.min(64 / img.naturalWidth, 24 / img.naturalHeight)
            const lh = img.naturalHeight * ratio
            doc.addImage(img, 'PNG', 14, 12, img.naturalWidth * ratio, lh)
            leftBottom = 12 + lh + 2; drewLogo = true
          }
        } catch { /* fall back to the company name */ }
      }
      if (!drewLogo) { doc.setFont(F, 'bold'); doc.setFontSize(18); doc.setTextColor(30, 30, 30); doc.text(orgProf?.company_name || '', 14, 22) }
      const addrLines = []
      if (orgProf?.bill_to_address) addrLines.push(orgProf.bill_to_address)
      const csz = [orgProf?.bill_to_city, orgProf?.bill_to_state, orgProf?.bill_to_zip].filter(Boolean).join(', ')
      if (csz) addrLines.push(csz)
      if (orgProf?.license_number) addrLines.push(`Lic #: ${orgProf.license_number}`)
      doc.setFont(F, 'normal'); doc.setFontSize(8); doc.setTextColor(130, 130, 130)
      addrLines.forEach((ln, i) => doc.text(ln, 14, leftBottom + 4 + i * 4))
      const leftEnd = leftBottom + 4 + addrLines.length * 4
      // "Quote" + number top-right, then the signed date
      doc.setFontSize(26); doc.setTextColor(TITLE[0], TITLE[1], TITLE[2])
      doc.text('Quote', pageWidth - 14, 22, { align: 'right' })
      doc.setTextColor(30, 30, 30)
      let rightY = 22
      if (qi.quote_number) { doc.setFontSize(13); rightY += 8; doc.text(`#${qi.quote_number}`, pageWidth - 14, rightY, { align: 'right' }) }
      doc.setFontSize(9); doc.setTextColor(100, 100, 100)
      if (qi.contract_number) { rightY += 6; doc.text(`Contract #: ${qi.contract_number}`, pageWidth - 14, rightY, { align: 'right' }) }
      rightY += 6
      doc.setFont(F, 'bold'); doc.setTextColor(30, 30, 30)
      doc.text(`Signed ${new Date(timestamp).toLocaleDateString('en-US')}`, pageWidth - 14, rightY, { align: 'right' })
      doc.setFont(F, 'normal')
      yPos = Math.max(leftEnd, rightY, 36) + 14

      // Prepared For / Sales Rep columns + TOTAL box
      const infoCol = (x, label, vals, width) => {
        doc.setFont(F, 'bold'); doc.setFontSize(9); doc.setTextColor(30, 30, 30)
        doc.text(label, x, yPos)
        doc.setFont(F, 'normal'); doc.setTextColor(70, 70, 70)
        let cy = yPos + 6
        for (const v of vals.filter(Boolean)) for (const ln of doc.splitTextToSize(String(v), width)) { doc.text(ln, x, cy); cy += 4.5 }
        return cy
      }
      const prepEnd = infoCol(14, 'Prepared For', [prop.company, prop.client_name, prop.client_email], 56)
      const repEnd = qi.rep_name || qi.rep_email ? infoCol(76, 'Sales Rep', [qi.rep_name, qi.rep_title, qi.rep_email, qi.rep_phone], 52) : yPos
      const bw = 62, bh = 30, bx = pageWidth - 14 - bw, by = yPos - 5
      doc.setFillColor(GREY[0], GREY[1], GREY[2]); doc.rect(bx, by, bw, bh, 'F')
      doc.setFont(F, 'bold'); doc.setFontSize(10); doc.setTextColor(30, 30, 30)
      doc.text('TOTAL', bx + 4, by + 7)
      doc.setFont(F, 'normal'); doc.setFontSize(18)
      doc.text(fmtUsd(grandTotal), bx + bw - 4, by + 19, { align: 'right' })
      if (qi.quote_expires_at) {
        doc.setFont(F, 'bold'); doc.setFontSize(8)
        doc.text(`Expires: ${new Date(qi.quote_expires_at + 'T00:00:00').toLocaleDateString('en-US')}`, bx + bw - 4, by + 26, { align: 'right' })
      }
      yPos = Math.max(prepEnd, repEnd, by + bh) + 6

      // Project bar, with the partner tier (and registered deal) when one applies
      const tierBar = !(prop.hide_material_prices || prop.lump_sum_pricing) && items.length > 0 && partnerPricing
      doc.setFillColor(GREY[0], GREY[1], GREY[2]); doc.rect(14, yPos, pageWidth - 28, 7, 'F')
      doc.setFont(F, 'bold'); doc.setFontSize(8); doc.setTextColor(60, 60, 60)
      doc.text('Project', 17, yPos + 4.8)
      if (tierBar) doc.text('Partner Pricing', pageWidth / 2 + 4, yPos + 4.8)
      doc.setFont(F, 'normal'); doc.setFontSize(10); doc.setTextColor(30, 30, 30)
      const projLines = doc.splitTextToSize(prop.proposal_name || 'Proposal', pageWidth / 2 - 24)
      doc.text(projLines, 17, yPos + 13)
      let tierLines = []
      if (tierBar) {
        const reg = partnerPricing.deal_reg_number || partnerPricing.deal_reg_points
          ? ` · Registered deal${partnerPricing.deal_reg_number ? ` #${partnerPricing.deal_reg_number}` : ''}${partnerPricing.deal_reg_points ? ` (+${partnerPricing.deal_reg_points}% off MSRP)` : ''}`
          : ''
        doc.setFontSize(9)
        tierLines = doc.splitTextToSize(`${partnerPricing.tier_name}${reg}`, pageWidth / 2 - 22)
        doc.text(tierLines, pageWidth / 2 + 4, yPos + 13)
      }
      yPos += 13 + (Math.max(projLines.length, tierLines.length, 1) - 1) * 5 + 9
    } else {
      // Header
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.rect(0, 0, pageWidth, 40, 'F')
      if (orgProf?.logo_url) {
        try {
          const img = new Image(); img.crossOrigin = 'anonymous'; img.src = orgProf.logo_url
          await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
          const maxW = 50, maxH = 26
          const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight)
          doc.addImage(img, 'PNG', 14, 8 + (maxH - img.naturalHeight * ratio) / 2, img.naturalWidth * ratio, img.naturalHeight * ratio)
        } catch (e) {
          doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.setFont(F, 'bold')
          doc.text(orgProf?.company_name || 'ForgePt.', 14, 22)
        }
      } else {
        doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.setFont(F, 'bold')
        doc.text(orgProf?.company_name || 'ForgePt.', 14, 22)
      }
      doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont(F, 'bold')
      doc.text('SIGNED PROPOSAL', pageWidth - 14, 18, { align: 'right' })
      doc.setFontSize(9); doc.setFont(F, 'normal')
      doc.text(`Signed ${new Date(timestamp).toLocaleString()}`, pageWidth - 14, 28, { align: 'right' })

      // Proposal info
      doc.setTextColor(0, 0, 0); doc.setFontSize(16); doc.setFont(F, 'bold')
      doc.text(prop.proposal_name || 'Proposal', 14, 55)
      doc.setFontSize(10); doc.setFont(F, 'normal'); doc.setTextColor(100, 100, 100)
      doc.text(`Prepared for: ${prop.company || ''} — ${prop.client_name || ''}`, 14, 65)
      doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, 72)

    }

    // About Us
    if (orgProf?.about_us) {
      doc.setFontSize(12); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
      doc.text('About Us', 14, yPos); yPos += 8
      doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
      const aboutLines = doc.splitTextToSize(orgProf.about_us, pageWidth - 28)
      doc.text(aboutLines, 14, yPos); yPos += aboutLines.length * 4.5 + 10
    }

    // Scope of Work
    if (prop.scope_of_work) {
      doc.setFontSize(12); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
      doc.text('Scope of Work', 14, yPos); yPos += 8
      doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
      const cleanSOW = prop.scope_of_work.replace(/^\*\*Scope of Work\*\*\s*/i, '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
      const sowLines = doc.splitTextToSize(cleanSOW, pageWidth - 28)
      doc.text(sowLines, 14, yPos); yPos += sowLines.length * 4.5 + 10
    }

    if (items.length > 0) {
      const isLumpSum = prop.hide_material_prices || prop.lump_sum_pricing
      const tierPdf = !isLumpSum && partnerPricing
      if (!isClean) {
        doc.setFontSize(12); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
        doc.text('Materials & Pricing', 14, yPos); yPos += 5
      }
      if (tierPdf && !isClean) {
        const reg = partnerPricing.deal_reg_number || partnerPricing.deal_reg_points
          ? ` · Registered deal${partnerPricing.deal_reg_number ? ` #${partnerPricing.deal_reg_number}` : ''}${partnerPricing.deal_reg_points ? ` (+${partnerPricing.deal_reg_points}% off MSRP)` : ''}`
          : ''
        doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(80, 80, 80)
        doc.text(`Partner tier: ${partnerPricing.tier_name}${reg}`, 14, yPos); yPos += 5
      }
      const money = (v) => `$${(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
      const disc = (i) => { const m = parseFloat(i.msrp_unit), p = parseFloat(i.customer_price_unit); return m > 0 && Number.isFinite(p) ? `${Math.round((1 - p / m) * 1000) / 10}%` : '—' }
      const signHead = isLumpSum ? [['Item', 'Part #', 'Qty']]
        : tierPdf ? [['Item', 'Part #', 'Qty', 'MSRP', 'Discount', 'Your Cost', 'Total']]
        : [['Item', 'Part #', 'Qty', 'Unit Price', 'Total']]
      const signRow = (i) => isLumpSum
        ? [i.item_name, pdfPartCell(i.part_number_sku || '—', i.spec_sheet_url), i.quantity]
        : tierPdf ? [i.item_name, pdfPartCell(i.part_number_sku || '—', i.spec_sheet_url), i.quantity, i.msrp_unit ? money(i.msrp_unit) : '—', disc(i), money(i.customer_price_unit), money(i.customer_price_total)]
        : [i.item_name, pdfPartCell(i.part_number_sku || '—', i.spec_sheet_url), i.quantity, `$${(i.customer_price_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(i.customer_price_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
      const classicStyles = { headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, footStyles: { fillColor: primaryRgb, textColor: [255, 255, 255], fontStyle: 'bold' }, alternateRowStyles: { fillColor: [245, 245, 245] }, styles: { fontSize: 9 }, showFoot: 'lastPage', didDrawCell: pdfLinkHook(doc) }
      // Clean: Qty first, stacked Part # / item / description cell, money right-aligned
      const money2 = (v) => `$${(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      const cleanHead = isLumpSum ? [['Qty', 'Item']]
        : tierPdf ? [['Qty', 'Item', 'MSRP', 'Discount', 'Dealer Price', 'Amount']]
        : [['Qty', 'Item', 'Unit Price', 'Amount']]
      const cleanRow = (i) => isLumpSum ? [i.quantity, cleanItemCell(i)]
        : tierPdf ? [i.quantity, cleanItemCell(i), i.msrp_unit ? money2(i.msrp_unit) : '—', disc(i), money2(i.customer_price_unit), money2(i.customer_price_total)]
        : [i.quantity, cleanItemCell(i), money2(i.customer_price_unit), money2(i.customer_price_total)]
      const cleanTbl = isClean ? makeCleanTable(doc, { font: F, strong: STRONG, strongTxt: STRONG_TXT, grey: GREY, moneyEnd: cleanHead[0].length }) : null
      const matHead = isClean ? oneLineHead(cleanHead) : signHead
      const matRow = isClean ? cleanRow : signRow
      const signStyles = isClean ? cleanTbl.styles : classicStyles
      const drawTbl = (opts) => isClean ? cleanTbl.draw(opts) : autoTable(doc, opts)

      if (sectionData.length > 0) {
        const pageHeight = doc.internal.pageSize.getHeight()
        const unsectioned = items.filter(i => !i.section_id)
        if (unsectioned.length > 0) {
          doc.setFontSize(9); doc.setFont(F, 'bold'); doc.setTextColor(100, 100, 100)
          doc.text('General', 14, yPos + 4); yPos += 6
          drawTbl({ startY: yPos, head: matHead, body: unsectioned.map(matRow), ...signStyles, showFoot: false })
          yPos = doc.lastAutoTable.finalY + 6
        }

        const renderSignSection = (section) => {
          const secItems = items.filter(i => i.section_id === section.id)
          const secLabor = section.include_labor ? (section.labor_items || []).filter(l => l.role) : []
          if (secItems.length === 0 && secLabor.length === 0) return
          const secMatTotal = secItems.reduce((s, i) => s + (i.customer_price_total || 0), 0)
          const secLaborTotal = secLabor.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
          const secTotal = secMatTotal + secLaborTotal
          if (yPos + 40 > pageHeight - 20) { doc.addPage(); yPos = 20 }
          doc.setFillColor(barFill[0], barFill[1], barFill[2])
          doc.rect(14, yPos, pageWidth - 28, 8, 'F')
          doc.setFontSize(9); doc.setFont(F, 'bold'); doc.setTextColor(barText[0], barText[1], barText[2])
          doc.text(section.name || 'Untitled Section', 17, yPos + 5.5)
          yPos += 10
          if (secItems.length > 0) {
            drawTbl({ startY: yPos, head: matHead, body: secItems.map(matRow), ...signStyles, showFoot: false })
            yPos = doc.lastAutoTable.finalY + 4
          }
          if (secLabor.length > 0) {
            const laborStyles = isClean ? { theme: 'plain', headStyles: { fillColor: STRONG, textColor: STRONG_TXT, fontStyle: 'normal' }, styles: { font: F, fontSize: 9 } } : classicStyles
            const lHead = prop.hide_labor_breakdown ? [['Role', 'Qty', 'Unit']] : [['Role', 'Qty', 'Unit', 'Total Labor']]
            const lRow = (l) => prop.hide_labor_breakdown
              ? [l.role, l.quantity, l.unit || 'hr']
              : [l.role, l.quantity, l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
            doc.setFontSize(8); doc.setFont(F, 'bold'); doc.setTextColor(100, 100, 100)
            doc.text('Section Labor', 14, yPos + 4); yPos += 6
            autoTable(doc, { startY: yPos, head: lHead, body: secLabor.map(lRow), ...laborStyles, showFoot: false })
            yPos = doc.lastAutoTable.finalY + 4
          }
          doc.setFontSize(9); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
          doc.text(`${section.name || 'Section'} Total: $${secTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos, { align: 'right' })
          yPos += 8
        }

        if (proposalLocations.length > 0) {
          for (const loc of proposalLocations) {
            const locSections = sectionData.filter(s => s.proposal_location_id === loc.id)
            if (locSections.length === 0) continue
            const locMat = locSections.reduce((sum, s) => sum + items.filter(i => i.section_id === s.id).reduce((ss, i) => ss + (i.customer_price_total || 0), 0), 0)
            const locLab = locSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
            const locTotal = locMat + locLab
            const locAddrParts = [loc.address, loc.city, loc.state].filter(Boolean)
            if (yPos + 50 > pageHeight - 20) { doc.addPage(); yPos = 20 }
            doc.setFontSize(14); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
            doc.text(loc.name || 'Unnamed Location', 14, yPos + 6)
            yPos += 9
            if (locAddrParts.length > 0) {
              doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(100, 100, 100)
              doc.text(locAddrParts.join(', '), 14, yPos)
              yPos += 6
            }
            doc.setDrawColor(RULE[0], RULE[1], RULE[2])
            doc.line(14, yPos, pageWidth - 14, yPos)
            yPos += 5
            for (const section of locSections) renderSignSection(section)
            doc.setFontSize(10); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
            doc.text(`${loc.name || 'Location'} Total: $${locTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos, { align: 'right' })
            doc.setDrawColor(RULE[0], RULE[1], RULE[2])
            doc.line(pageWidth - 80, yPos + 2, pageWidth - 14, yPos + 2)
            yPos += 10
          }
          for (const section of sectionData.filter(s => !s.proposal_location_id)) renderSignSection(section)
        } else {
          for (const section of sectionData) renderSignSection(section)
        }
        yPos += 4
      } else {
        if (isClean) drawTbl({ startY: yPos, head: matHead, body: items.map(matRow), ...signStyles, showFoot: false })
        else autoTable(doc, { startY: yPos, head: signHead, body: items.map(signRow), foot: isLumpSum ? [['', 'Materials Total', `$${mTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]] : [[...(tierPdf ? ['', ''] : []), '', '', '', 'Total', `$${mTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]], ...signStyles })
      }
    }

    // Labor
    const pdfLabor = (prop.labor_items || []).filter(l => l.role)
    const propLaborStyles = isClean
      ? { theme: 'plain', headStyles: { fillColor: STRONG, textColor: STRONG_TXT, fontStyle: 'normal' }, footStyles: { fillColor: GREY, textColor: [30, 30, 30], fontStyle: 'bold' }, styles: { font: F, fontSize: 9 }, showFoot: 'lastPage' }
      : { headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, footStyles: { fillColor: primaryRgb, textColor: [255, 255, 255], fontStyle: 'bold' }, alternateRowStyles: { fillColor: [245, 245, 245] }, styles: { fontSize: 9 }, showFoot: 'lastPage' }
    if (pdfLabor.length > 0) {
      const afterY = sectionData.length > 0 ? yPos + 4 : (doc.lastAutoTable ? doc.lastAutoTable.finalY + 10 : yPos + 10)
      doc.setFontSize(12); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
      doc.text('Labor', 14, afterY)
      if (prop.hide_labor_breakdown) {
        autoTable(doc, { startY: afterY + 5, head: [['Role', 'Qty', 'Unit']], body: pdfLabor.map(l => [l.role, l.quantity, l.unit || 'hr']), foot: [['', '', `Total Labor: $${lTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]], ...propLaborStyles })
      } else {
        autoTable(doc, { startY: afterY + 5, head: [['Role', 'Qty', 'Unit', 'Total Labor']], body: pdfLabor.map(l => [l.role, l.quantity, l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]), foot: [['', '', 'Total Labor', `$${lTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]], ...propLaborStyles })
      }
    }

    // Grand total summary — skip when there are no materials or labor (SLA-only proposals)
    if (items.length === 0 && allLaborTotal === 0) {
      // jump straight to terms/signature pages
    } else {
    let summaryY = doc.lastAutoTable ? doc.lastAutoTable.finalY + 8 : yPos + 8
    const pageHeight = doc.internal.pageSize.getHeight()
    const signShippingLines = [...sectionData.filter(s => parseFloat(s.shipping_fee) > 0).map(s => ({ label: s.shipping_description || `Shipping — ${s.name}`, amt: parseFloat(s.shipping_fee) })), ...(signShippingFee > 0 ? [{ label: prop?.shipping_description || 'Shipping & Handling', amt: signShippingFee }] : [])]
    const summaryHeight = 16 + (allLaborTotal > 0 ? 7 : 0) + (taxRate > 0 ? 7 : 0) + signShippingLines.length * 7 + 12
    if (summaryY + summaryHeight > pageHeight - 20) { doc.addPage(); summaryY = 20 }
    const summaryX = pageWidth - 96
    doc.setDrawColor(200, 200, 200)
    doc.line(summaryX, summaryY, pageWidth - 14, summaryY)
    summaryY += 6
    doc.setFontSize(10); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
    doc.text(isClean ? 'Subtotal:' : 'Materials Total:', summaryX, summaryY)
    doc.text(`$${mTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, summaryY, { align: 'right' })
    summaryY += 7
    if (allLaborTotal > 0) {
      doc.text('Labor Total:', summaryX, summaryY)
      doc.text(`$${allLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, summaryY, { align: 'right' })
      summaryY += 7
    }
    if (taxRate > 0) {
      doc.text(`Tax (${taxRate}% on materials):`, summaryX, summaryY)
      doc.text(`$${taxAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, summaryY, { align: 'right' })
      summaryY += 7
    }
    for (const sl of signShippingLines) {
      doc.text(`${sl.label}:`, summaryX, summaryY)
      doc.text(`$${sl.amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, summaryY, { align: 'right' })
      summaryY += 7
    }
    if (isClean) {
      doc.setFillColor(STRONG[0], STRONG[1], STRONG[2])
      doc.rect(summaryX - 4, summaryY - 3, pageWidth - 14 - (summaryX - 4), 9, 'F')
      const totTxt = colorBands ? STRONG_TXT : [30, 30, 30]
      doc.setFontSize(11); doc.setFont(F, 'bold'); doc.setTextColor(totTxt[0], totTxt[1], totTxt[2])
      doc.text('Total', summaryX, summaryY + 3)
      doc.text(`$${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 16, summaryY + 3, { align: 'right' })
    } else {
    doc.setDrawColor(RULE[0], RULE[1], RULE[2])
    doc.line(summaryX, summaryY - 2, pageWidth - 14, summaryY - 2)
    doc.setFontSize(11); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
    doc.text('Grand Total:', summaryX, summaryY + 4)
    doc.setTextColor(200, 98, 42)
    doc.text(`$${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, summaryY + 4, { align: 'right' })
    }
    } // end grand total block

    // T&C and Warranty
    const signEffectiveTerms = prop.show_terms !== false ? (prop.terms_text || orgProf?.terms_and_conditions || null) : null
    const signWarrantyTemplates = orgProf?.warranty_templates || []
    const signSelectedTemplate = signWarrantyTemplates.find(t => t.id === prop.warranty_template_id)
    const signEffectiveWarranty = prop.show_warranty !== false ? (prop.warranty_text || signSelectedTemplate?.text || null) : null

    if (signEffectiveTerms || signEffectiveWarranty) {
      doc.addPage()
      const pageH = doc.internal.pageSize.getHeight()
      const lineH = 4.5
      const renderSignTextBlock = (title, text, startY) => {
        let ty = startY
        doc.setFontSize(12); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
        doc.text(title, 14, ty); ty += 12
        doc.setTextColor(60, 60, 60)
        ty = renderHtmlToPdf(doc, text, { x: 14, startY: ty, maxWidth: pageWidth - 28, fontSize: 9, lineH, pageH, font: F })
        return ty
      }
      let ty = 20
      if (signEffectiveTerms) { ty = renderSignTextBlock('Terms and Conditions', signEffectiveTerms, ty); ty += 10 }
      if (signEffectiveWarranty) {
        if (ty > 30 && ty + 40 > doc.internal.pageSize.getHeight()) { doc.addPage(); ty = 20 }
        renderSignTextBlock('Warranty', signEffectiveWarranty, ty)
      }
    }

    // Service Agreement pages (one per agreement)
    const slaArr = (prop.sla_contracts?.length > 0) ? prop.sla_contracts : (prop.sla_contract ? [prop.sla_contract] : [])
    for (let slaIdx = 0; slaIdx < slaArr.length; slaIdx++) {
      const slaCon = slaArr[slaIdx]
      const slaIsAccepted = contractAcceptance.sla ? contractAcceptance.sla[slaIdx] !== false : true
      doc.addPage()
      if (!slaIsAccepted) {
        doc.setFillColor(185, 28, 28); doc.rect(0, 0, pageWidth, 12, 'F')
        doc.setFontSize(8); doc.setFont(F, 'bold'); doc.setTextColor(255, 255, 255)
        doc.text('DECLINED BY CLIENT — This service agreement was not accepted', pageWidth / 2, 8, { align: 'center' })
      }
      const slaStartY = slaIsAccepted ? 20 : 22
      doc.setFontSize(13); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
      doc.text(slaCon.name || 'Service Level Agreement', 14, slaStartY)
      doc.setDrawColor(RULE[0], RULE[1], RULE[2])
      doc.line(14, slaStartY + 4, pageWidth - 14, slaStartY + 4)
      let slaY = slaStartY + 14
      const slaDetails = [
        slaCon.response_time_hours ? ['Response Time', `${slaCon.response_time_hours} hours`] : null,
        ['Billing', slaCon.billing_frequency || 'Quarterly'],
        ['Standard Rate', `$${slaCon.labor_rate || 100}/hr`],
        slaCon.emergency_rate ? ['Emergency Rate', `$${slaCon.emergency_rate}/hr`] : null,
        slaCon.maintenance_calls_per_year > 0 ? ['Maintenance Visits', `${slaCon.maintenance_calls_per_year}/year included`] : null,
        slaCon.recurring_fee > 0 ? ['Recurring Fee', `$${slaCon.recurring_fee} (${slaCon.billing_frequency || 'Quarterly'})`] : null,
        slaCon.start_date ? ['Term', `${new Date(slaCon.start_date).toLocaleDateString()} – ${slaCon.end_date ? new Date(slaCon.end_date).toLocaleDateString() : 'TBD'}`] : null,
        slaCon.auto_renew ? ['Auto-Renew', 'Yes'] : null,
      ].filter(Boolean)
      slaDetails.forEach(([label, value]) => {
        doc.setFontSize(9); doc.setFont(F, 'bold'); doc.setTextColor(60, 60, 60)
        doc.text(`${label}:`, 14, slaY)
        doc.setFont(F, 'normal'); doc.text(value, 70, slaY)
        slaY += 7
      })
      if (slaCon.body) {
        slaY += 4
        const resolvedSLABody = slaCon.body
          .replace(/\{\{companyName\}\}/g, orgProf?.company_name || prop.company || '')
          .replace(/\{\{clientName\}\}/g, prop.company || '')
          .replace(/\{\{proposalName\}\}/g, prop.proposal_name || '')
          .replace(/\{\{responseTime\}\}/g, slaCon.response_time_hours ? `${slaCon.response_time_hours} hours` : 'as scheduled')
          .replace(/\{\{billingFrequency\}\}/g, slaCon.billing_frequency || 'Quarterly')
          .replace(/\{\{laborRate\}\}/g, `${slaCon.labor_rate || 100}`)
          .replace(/\{\{emergencyRate\}\}/g, `${slaCon.emergency_rate || 150}`)
          .replace(/\{\{tierName\}\}/g, slaCon.tier_name || slaCon.name || '')
          .replace(/\{\{maintenanceCalls\}\}/g, `${slaCon.maintenance_calls_per_year || 0}`)
          .replace(/\{\{initialFee\}\}/g, `${slaCon.initial_fee || 0}`)
          .replace(/\{\{recurringFee\}\}/g, `${slaCon.recurring_fee || 0}`)
        doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
        const slaBodyLines = doc.splitTextToSize(resolvedSLABody, pageWidth - 28)
        doc.text(slaBodyLines, 14, slaY)
        slaY += slaBodyLines.length * 4.5 + 10
      } else { slaY += 10 }
      if (slaIsAccepted) {
        doc.setFontSize(11); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
        doc.text('Service Agreement Acceptance', 14, slaY)
        doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60); doc.setDrawColor(180, 180, 180)
        const ss1 = slaY + 14
        doc.text('Client Signature:', 14, ss1); doc.line(50, ss1, 140, ss1)
        doc.text('Date:', 150, ss1); doc.line(163, ss1, pageWidth - 14, ss1)
        const ss2 = ss1 + 16; doc.text('Printed Name:', 14, ss2); doc.line(50, ss2, pageWidth - 14, ss2)
      } else {
        doc.setFontSize(10); doc.setFont(F, 'bold'); doc.setTextColor(185, 28, 28)
        doc.text('Client declined this service agreement', 14, slaY)
      }
    }

    // Monitoring Contract pages (one per contract)
    const monArr = (prop.monitoring_contracts?.length > 0) ? prop.monitoring_contracts : (prop.monitoring_contract ? [prop.monitoring_contract] : [])
    for (let monIdx = 0; monIdx < monArr.length; monIdx++) {
      const monCon = monArr[monIdx]
      const monIsAccepted = contractAcceptance.monitoring ? contractAcceptance.monitoring[monIdx] !== false : true
      doc.addPage()
      if (!monIsAccepted) {
        doc.setFillColor(185, 28, 28); doc.rect(0, 0, pageWidth, 12, 'F')
        doc.setFontSize(8); doc.setFont(F, 'bold'); doc.setTextColor(255, 255, 255)
        doc.text('DECLINED BY CLIENT — This monitoring contract was not accepted', pageWidth / 2, 8, { align: 'center' })
      }
      const monStartY = monIsAccepted ? 20 : 22
      doc.setFontSize(13); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
      doc.text(monCon.name || 'Monitoring Contract', 14, monStartY)
      doc.setDrawColor(RULE[0], RULE[1], RULE[2])
      doc.line(14, monStartY + 4, pageWidth - 14, monStartY + 4)
      let monY = monStartY + 14
      const monDetails = [
        ['Monthly Fee', `$${monCon.monthly_fee || 49}/mo`],
        ['Billing', monCon.billing_frequency || 'Monthly'],
        monCon.monitored_systems ? ['Monitored Systems', monCon.monitored_systems] : null,
        ['Escalation Contacts', `${monCon.escalation_contacts || 2}`],
        monCon.start_date ? ['Term', `${new Date(monCon.start_date).toLocaleDateString()} – ${monCon.end_date ? new Date(monCon.end_date).toLocaleDateString() : 'TBD'}`] : null,
        monCon.auto_renew ? ['Auto-Renew', 'Yes'] : null,
      ].filter(Boolean)
      monDetails.forEach(([label, value]) => {
        doc.setFontSize(9); doc.setFont(F, 'bold'); doc.setTextColor(60, 60, 60)
        doc.text(`${label}:`, 14, monY)
        doc.setFont(F, 'normal'); doc.text(String(value), 70, monY)
        monY += 7
      })
      if (monCon.body) {
        monY += 4
        const resolvedMonBody = monCon.body
          .replace(/\{\{companyName\}\}/g, orgProf?.company_name || prop.company || '')
          .replace(/\{\{clientName\}\}/g, prop.company || '')
          .replace(/\{\{proposalName\}\}/g, prop.proposal_name || '')
          .replace(/\{\{monthlyFee\}\}/g, `${monCon.monthly_fee || 49}`)
          .replace(/\{\{monitoredSystems\}\}/g, monCon.monitored_systems || '')
          .replace(/\{\{billingFrequency\}\}/g, monCon.billing_frequency || 'Monthly')
          .replace(/\{\{escalationContacts\}\}/g, `${monCon.escalation_contacts || 2}`)
        doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
        const monBodyLines = doc.splitTextToSize(resolvedMonBody, pageWidth - 28)
        doc.text(monBodyLines, 14, monY)
        monY += monBodyLines.length * 4.5 + 10
      } else { monY += 10 }
      if (monIsAccepted) {
        doc.setFontSize(11); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
        doc.text('Monitoring Contract Acceptance', 14, monY)
        doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60); doc.setDrawColor(180, 180, 180)
        const ms1 = monY + 14
        doc.text('Client Signature:', 14, ms1); doc.line(50, ms1, 140, ms1)
        doc.text('Date:', 150, ms1); doc.line(163, ms1, pageWidth - 14, ms1)
        const ms2 = ms1 + 16; doc.text('Printed Name:', 14, ms2); doc.line(50, ms2, pageWidth - 14, ms2)
      } else {
        doc.setFontSize(10); doc.setFont(F, 'bold'); doc.setTextColor(185, 28, 28)
        doc.text('Client declined this monitoring contract', 14, monY)
      }
    }

    // Signature confirmation page
    doc.addPage()
    if (!isClean) {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.rect(0, 0, pageWidth, 8, 'F')
    }
    doc.setFontSize(16); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
    doc.text('Electronic Signature Confirmation', 14, 28)
    doc.setFontSize(10); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
    doc.text(`Proposal: ${prop.proposal_name}`, 14, 42)
    doc.text(`Client: ${prop.client_name || ''} — ${prop.company || ''}`, 14, 50)
    doc.text(`Email: ${prop.client_email || ''}`, 14, 58)
    doc.setFontSize(10); doc.setFont(F, 'bold'); doc.setTextColor(HEAD[0], HEAD[1], HEAD[2])
    doc.text('Signature Details', 14, 74)
    doc.setDrawColor(RULE[0], RULE[1], RULE[2])
    doc.line(14, 76, pageWidth - 14, 76)
    doc.setFontSize(10); doc.setFont(F, 'normal'); doc.setTextColor(60, 60, 60)
    doc.text(`Signed by: ${name}`, 14, 86)
    doc.text(`Date & Time: ${new Date(timestamp).toLocaleString()}`, 14, 94)
    const acceptedInitial = (prop.sla_contracts?.length > 0 ? prop.sla_contracts : (prop.sla_contract ? [prop.sla_contract] : [])).reduce((sum, c, i) => (contractAcceptance.sla ? contractAcceptance.sla[i] !== false : true) ? sum + (parseFloat(c.initial_fee) || 0) : sum, 0)
    const totalAtSigning = grandTotal + acceptedInitial
    doc.text(`Proposal Total: $${totalAtSigning.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, 14, 102)
    doc.setFillColor(248, 249, 250); doc.rect(14, 114, pageWidth - 28, 36, 'F')
    doc.setDrawColor(220, 220, 220); doc.rect(14, 114, pageWidth - 28, 36, 'S')
    doc.setFontSize(22); doc.setFont(F, 'italic'); doc.setTextColor(...(isClean ? TITLE : primaryRgb))
    doc.text(name, 24, 137)
    doc.setFontSize(8); doc.setFont(F, 'normal'); doc.setTextColor(150, 150, 150)
    doc.text(`Electronic signature recorded ${new Date(timestamp).toLocaleString()}`, 14, 158)
    doc.text('This electronic signature is legally binding and equivalent to a handwritten signature.', 14, 165)
    const ph = doc.internal.pageSize.getHeight()
    if (isClean) {
      // Footer on every page, like the Clean quote
      const pageCount = doc.getNumberOfPages()
      const contact = qi.rep_email ? ` Questions? Contact ${qi.rep_email}.` : ''
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i)
        doc.setDrawColor(225, 225, 225); doc.setLineWidth(0.2); doc.line(14, ph - 13, pageWidth - 14, ph - 13)
        doc.setFont(F, 'normal'); doc.setFontSize(7.5); doc.setTextColor(130, 130, 130)
        doc.text(`Unless otherwise noted, all prices are in US dollars.${contact}`, 14, ph - 8, { maxWidth: pageWidth - 80 })
        const pageLabel = `Signed copy  ·  Page ${i} of ${pageCount}`
        doc.text(qi.quote_number ? `Quote #${qi.quote_number}  ·  ${pageLabel}` : pageLabel, pageWidth - 14, ph - 8, { align: 'right' })
      }
    } else {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.rect(0, ph - 12, pageWidth, 12, 'F')
      doc.setFontSize(8); doc.setTextColor(255, 255, 255); doc.setFont(F, 'normal')
      doc.text(`${orgProf?.company_name || 'ForgePt.'} · Signed Proposal · Confidential`, pageWidth / 2, ph - 4, { align: 'center' })
    }

    return doc
  }

  const submitSignature = async () => {
    if (!signerName.trim()) return
    setSigning(true)
    try {
      const now = new Date().toISOString()
      const acceptance = { sla: slaAccepted, monitoring: monitoringAccepted }

      // The signed copy is built here and stored by the server (non-fatal if it fails)
      let pdfBase64 = null
      try {
        const doc = await generateSignedPDF(signerName.trim(), now, lineItems, proposal, orgProfile, sections, acceptance)
        pdfBase64 = doc.output('datauristring').split(',')[1]
      } catch (pdfErr) { console.error('PDF generation error (non-fatal):', pdfErr) }

      // The server records the signer's IP and refuses a second signature
      const { ok, data: res } = await publicLink('sign_submit', token, { name: signerName.trim(), acceptance, pdfBase64 })
      if (!ok) {
        if (res?.signed_at) { setSigned(true); setSignedAt(res.signed_at); setSigning(false); return }
        throw new Error(res?.error || 'Sign failed')
      }
      setSigned(true); setSignedAt(res.signed_at || now)
    } catch (e) { alert(e?.message && e.message !== 'Sign failed' ? e.message : 'Error submitting signature. Please try again.') }
    setSigning(false)
  }

  const fmt = (n) => (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const materialsTotal = lineItems.reduce((sum, i) => sum + (i.customer_price_total || 0), 0)
  const proposalLaborTotal = (proposal?.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
  const sectionLaborTotal = sections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
  const laborTotal = proposalLaborTotal + sectionLaborTotal
  const taxRate = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
  const taxAmount = Math.round(materialsTotal * (taxRate / 100) * 100) / 100
  const htmlShippingFee = parseFloat(proposal?.shipping_fee) || 0
  const htmlSectionShipping = sections.reduce((sum, s) => sum + (parseFloat(s.shipping_fee) || 0), 0)
  const grandTotal = materialsTotal + laborTotal + taxAmount + htmlShippingFee + htmlSectionShipping
  const acceptedSlaInitialFees = slaContracts.reduce((sum, c, i) => slaAccepted[i] !== false ? sum + (parseFloat(c.initial_fee) || 0) : sum, 0)
  const totalUpfront = grandTotal + acceptedSlaInitialFees
  const acceptedSlaRecurring = slaContracts.filter((c, i) => slaAccepted[i] !== false && (parseFloat(c.recurring_fee) || 0) > 0)
  const acceptedMonRecurring = monitoringContracts.filter((c, i) => monitoringAccepted[i] !== false && (parseFloat(c.monthly_fee) || 0) > 0)
  const hasContracts = slaContracts.length > 0 || monitoringContracts.length > 0

  if (loading) return <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center"><div className="text-center"><h1 className="text-white text-2xl font-bold mb-2">ForgePt<span className="text-[#C8622A]">.</span></h1><p className="text-[#8A9AB0] text-sm">Loading proposal...</p></div></div>
  if (error) return <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center px-4"><div className="text-center max-w-md"><h1 className="text-white text-2xl font-bold mb-2">ForgePt<span className="text-[#C8622A]">.</span></h1><div className="bg-[#1a2d45] rounded-2xl p-8 mt-6"><p className="text-red-400 text-lg font-semibold mb-2">⚠ Link Error</p><p className="text-[#8A9AB0] text-sm">{error}</p></div></div></div>

  return (
    <div className="min-h-screen bg-[#0F1C2E]">
      <div className="bg-[#1a2d45] border-b border-[#2a3d55] px-6 py-4">
        <div className="max-w-3xl mx-auto flex justify-between items-center">
          <h1 className="text-white text-xl font-bold">ForgePt<span className="text-[#C8622A]">.</span></h1>
          <span className="text-[#8A9AB0] text-sm">Proposal Review & Signature</span>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="bg-[#1a2d45] rounded-xl p-6">
          <h2 className="text-white text-2xl font-bold mb-1">{proposal?.proposal_name}</h2>
          <p className="text-[#8A9AB0]">Prepared for: {proposal?.company} — {proposal?.client_name}</p>
          {signed && (
            <div className="mt-4 bg-green-500/10 border border-green-500/30 rounded-xl px-4 py-3 flex items-center gap-3">
              <span className="text-green-400 text-xl">✓</span>
              <div>
                <p className="text-green-400 font-semibold text-sm">Signed by {signerName}</p>
                <p className="text-[#8A9AB0] text-xs">{signedAt ? new Date(signedAt).toLocaleString() : ''}</p>
              </div>
            </div>
          )}
        </div>

        {orgProfile?.about_us && (
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <h3 className="text-white font-bold text-lg mb-4">About Us</h3>
            <RichTextDisplay text={orgProfile.about_us} className="text-[#D6E4F0]" />
          </div>
        )}

        {proposal?.scope_of_work && (
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <h3 className="text-white font-bold text-lg mb-4">Scope of Work</h3>
            <p className="text-[#D6E4F0] text-sm leading-relaxed whitespace-pre-wrap">
              {proposal.scope_of_work.replace(/^\*\*Scope of Work\*\*\s*/i, '').replace(/\*\*(.*?)\*\*/g, '$1').trim()}
            </p>
          </div>
        )}

        {lineItems.length > 0 && (
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <h3 className="text-white font-bold text-lg mb-4">Materials & Pricing</h3>
            {(() => {
              const isLumpSum = proposal?.hide_material_prices || proposal?.lump_sum_pricing
              const colSpan = isLumpSum ? 2 : 4
              const ItemTable = ({ items }) => (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#2a3d55]">
                      <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Item</th>
                      <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Part #</th>
                      <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Qty</th>
                      {!isLumpSum && <>
                        <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Unit Price</th>
                        <th className="text-[#8A9AB0] text-right py-2 font-normal">Total</th>
                      </>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, i) => (
                      <tr key={i} className="border-b border-[#2a3d55]/50">
                        <td className="text-white py-3 pr-4">{item.item_name}</td>
                        <td className="text-[#8A9AB0] py-3 pr-4"><PartNumber item={item} /></td>
                        <td className="text-white py-3 pr-4 text-right">{item.quantity} {item.unit || 'ea'}</td>
                        {!isLumpSum && <>
                          <td className="text-white py-3 pr-4 text-right">${fmt(item.customer_price_unit)}</td>
                          <td className="text-white py-3 text-right">${fmt(item.customer_price_total)}</td>
                        </>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )

              const generalLaborItems = (proposal?.labor_items || []).filter(l => l.role)
              const generalLaborBlock = generalLaborItems.length > 0 ? (
                <div className="border border-[#2a3d55] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-[#0F1C2E] border-b border-[#2a3d55]">
                    <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide">General Labor</p>
                  </div>
                  <div className="p-4">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#2a3d55]">
                          <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Role</th>
                          <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Qty</th>
                          <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Unit</th>
                          {!proposal?.hide_labor_breakdown && <th className="text-[#8A9AB0] text-right py-2 font-normal">Total</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {generalLaborItems.map((l, i) => (
                          <tr key={i} className="border-b border-[#2a3d55]/50">
                            <td className="text-white py-3 pr-4">{l.role}</td>
                            <td className="text-white py-3 pr-4 text-right">{l.quantity}</td>
                            <td className="text-[#8A9AB0] py-3 pr-4">{l.unit || 'hr'}</td>
                            {!proposal?.hide_labor_breakdown && (
                              <td className="text-white py-3 text-right">${fmt(parseFloat(l.customer_price) || 0)}</td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null

              const SectionCard = ({ section }) => {
                const secItems = lineItems.filter(l => l.section_id === section.id)
                const secLabor = section.include_labor ? (section.labor_items || []).filter(l => l.role) : []
                if (secItems.length === 0 && secLabor.length === 0) return null
                const secMatTotal = secItems.reduce((s, i) => s + (i.customer_price_total || 0), 0)
                const secLaborTotal = secLabor.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
                const secTotal = secMatTotal + secLaborTotal
                return (
                  <div key={section.id} className="border border-[#2a3d55] rounded-xl overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 bg-[#0F1C2E] border-b border-[#2a3d55]">
                      <div className="flex items-center gap-2">
                        <div className="w-1.5 h-5 rounded-full bg-[#C8622A]" />
                        <span className="text-white font-semibold text-sm">{section.name || 'Untitled Section'}</span>
                      </div>
                      <span className="text-[#8A9AB0] text-xs">Section Total: <span className="text-white font-bold">${fmt(secTotal)}</span></span>
                    </div>
                    <div className="p-4">
                      {secItems.length > 0 && <ItemTable items={secItems} />}
                      {secLabor.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-[#2a3d55]">
                          <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">Section Labor</p>
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-[#2a3d55]">
                                <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Role</th>
                                <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Qty</th>
                                <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Unit</th>
                                {!proposal?.hide_labor_breakdown && <th className="text-[#8A9AB0] text-right py-2 font-normal">Total</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {secLabor.map((l, i) => (
                                <tr key={i} className="border-b border-[#2a3d55]/30">
                                  <td className="text-white py-2 pr-4">{l.role}</td>
                                  <td className="text-[#8A9AB0] py-2 pr-4 text-right">{l.quantity}</td>
                                  <td className="text-[#8A9AB0] py-2 pr-4">{l.unit || 'hr'}</td>
                                  {!proposal?.hide_labor_breakdown && <td className="text-white py-2 text-right">${fmt(parseFloat(l.customer_price) || 0)}</td>}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )
              }

              if (sections.length > 0) {
                const unsectioned = lineItems.filter(l => !l.section_id)
                return (
                  <div className="space-y-4 overflow-x-auto">
                    {unsectioned.length > 0 && (
                      <div>
                        <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-2">General</p>
                        <ItemTable items={unsectioned} />
                      </div>
                    )}
                    {proposalLocations.length > 0 ? (
                      <>
                        {proposalLocations.map(loc => {
                          const locSections = sections.filter(s => s.proposal_location_id === loc.id)
                          if (locSections.length === 0) return null
                          const locMat = locSections.reduce((sum, s) => sum + lineItems.filter(i => i.section_id === s.id).reduce((ss, i) => ss + (i.customer_price_total || 0), 0), 0)
                          const locLab = locSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).filter(l => l.role).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
                          const locTotal = locMat + locLab
                          const locAddrParts = [loc.address, loc.city, loc.state].filter(Boolean)
                          return (
                            <div key={loc.id} className="space-y-3">
                              <div className="pb-2 border-b-2 border-[#C8622A]">
                                <h3 className="text-white font-bold text-base">{loc.name || 'Unnamed Location'}</h3>
                                {locAddrParts.length > 0 && <p className="text-[#8A9AB0] text-xs mt-0.5">{locAddrParts.join(', ')}</p>}
                              </div>
                              <div className="space-y-3">
                                {locSections.map(s => <SectionCard key={s.id} section={s} />)}
                              </div>
                              <div className="text-right">
                                <span className="text-[#8A9AB0] text-sm font-semibold">{loc.name || 'Location'} Total: </span>
                                <span className="text-white font-bold">${fmt(locTotal)}</span>
                              </div>
                            </div>
                          )
                        })}
                        {sections.filter(s => !s.proposal_location_id).map(s => <SectionCard key={s.id} section={s} />)}
                      </>
                    ) : (
                      sections.map(section => <SectionCard key={section.id} section={section} />)
                    )}
                    {generalLaborBlock}
                    <table className="w-full text-sm">
                      <tfoot>
                        <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-4 text-right font-semibold">Materials Total</td><td className="text-white pt-4 text-right font-bold">${fmt(materialsTotal)}</td></tr>
                        {laborTotal > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">Labor Total</td><td className="text-white pt-1 text-right font-bold">${fmt(laborTotal)}</td></tr>}
                        {taxRate > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">Tax ({taxRate}%)</td><td className="text-white pt-1 text-right font-bold">${fmt(taxAmount)}</td></tr>}
                        {sections.filter(s => parseFloat(s.shipping_fee) > 0).map(s => <tr key={s.id}><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">{s.shipping_description || `Shipping — ${s.name}`}</td><td className="text-white pt-1 text-right font-bold">${fmt(parseFloat(s.shipping_fee))}</td></tr>)}
                        {htmlShippingFee > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">{proposal?.shipping_description || 'Shipping & Handling'}</td><td className="text-white pt-1 text-right font-bold">${fmt(htmlShippingFee)}</td></tr>}
                        <tr className="border-t border-[#2a3d55]"><td colSpan={colSpan} className="text-white pt-3 text-right font-bold text-base">Grand Total</td><td className="text-[#C8622A] pt-3 text-right font-bold text-lg">${fmt(grandTotal)}</td></tr>
                      </tfoot>
                    </table>
                  </div>
                )
              }

              // No sections — flat render
              return (
                <div className="space-y-4">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#2a3d55]">
                          <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Item</th>
                          <th className="text-[#8A9AB0] text-left py-2 pr-4 font-normal">Part #</th>
                          <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Qty</th>
                          {!isLumpSum && <>
                            <th className="text-[#8A9AB0] text-right py-2 pr-4 font-normal">Unit Price</th>
                            <th className="text-[#8A9AB0] text-right py-2 font-normal">Total</th>
                          </>}
                        </tr>
                      </thead>
                      <tbody>
                        {lineItems.map((item, i) => (
                          <tr key={i} className="border-b border-[#2a3d55]/50">
                            <td className="text-white py-3 pr-4">{item.item_name}</td>
                            <td className="text-[#8A9AB0] py-3 pr-4"><PartNumber item={item} /></td>
                            <td className="text-white py-3 pr-4 text-right">{item.quantity} {item.unit || 'ea'}</td>
                            {!isLumpSum && <>
                              <td className="text-white py-3 pr-4 text-right">${fmt(item.customer_price_unit)}</td>
                              <td className="text-white py-3 text-right">${fmt(item.customer_price_total)}</td>
                            </>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {generalLaborBlock}
                  <table className="w-full text-sm">
                    <tfoot>
                      <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-4 text-right font-semibold">Materials Total</td><td className="text-white pt-4 text-right font-bold">${fmt(materialsTotal)}</td></tr>
                      {laborTotal > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">Labor Total</td><td className="text-white pt-1 text-right font-bold">${fmt(laborTotal)}</td></tr>}
                      {taxRate > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">Tax ({taxRate}%)</td><td className="text-white pt-1 text-right font-bold">${fmt(taxAmount)}</td></tr>}
                      {sections.filter(s => parseFloat(s.shipping_fee) > 0).map(s => <tr key={s.id}><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">{s.shipping_description || `Shipping — ${s.name}`}</td><td className="text-white pt-1 text-right font-bold">${fmt(parseFloat(s.shipping_fee))}</td></tr>)}
                      {htmlShippingFee > 0 && <tr><td colSpan={colSpan} className="text-[#8A9AB0] pt-1 text-right font-semibold">{proposal?.shipping_description || 'Shipping & Handling'}</td><td className="text-white pt-1 text-right font-bold">${fmt(htmlShippingFee)}</td></tr>}
                      <tr className="border-t border-[#2a3d55]"><td colSpan={colSpan} className="text-white pt-3 text-right font-bold text-base">Grand Total</td><td className="text-[#C8622A] pt-3 text-right font-bold text-lg">${fmt(grandTotal)}</td></tr>
                    </tfoot>
                  </table>
                </div>
              )
            })()}
          </div>
        )}

        {terms && (
          <div className="bg-[#1a2d45] rounded-xl p-6">
            <h3 className="text-white font-bold text-lg mb-4">Terms and Conditions</h3>
            <RichTextDisplay text={terms} className="text-[#D6E4F0]" />
          </div>
        )}

        {slaContracts.map((slaC, idx) => {
          const accepted = slaAccepted[idx] !== false
          return (
          <div key={idx} className={`bg-[#1a2d45] rounded-xl p-6 transition-opacity duration-200 ${accepted ? '' : 'opacity-60'}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <h3 className="text-white font-bold text-lg">📋 {slaC.name || 'Service Level Agreement'}</h3>
              <div className="flex items-center gap-2 shrink-0">
                {!accepted && <span className="bg-red-500/20 text-red-400 text-xs font-bold px-2 py-0.5 rounded">DECLINED</span>}
                <div className="flex rounded-lg overflow-hidden border border-[#2a3d55] text-xs font-semibold">
                  <button onClick={() => { const n = [...slaAccepted]; n[idx] = true; setSlaAccepted(n) }}
                    className={`px-3 py-1.5 transition-colors ${accepted ? 'bg-green-700 text-white' : 'bg-[#0F1C2E] text-[#8A9AB0] hover:text-white'}`}>Accept</button>
                  <button onClick={() => { const n = [...slaAccepted]; n[idx] = false; setSlaAccepted(n) }}
                    className={`px-3 py-1.5 transition-colors ${!accepted ? 'bg-red-700 text-white' : 'bg-[#0F1C2E] text-[#8A9AB0] hover:text-white'}`}>Decline</button>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              {slaC.response_time_hours && <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Response Time</p><p className="text-white text-sm font-semibold">{slaC.response_time_hours} hours</p></div>}
              <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Billing</p><p className="text-white text-sm font-semibold">{slaC.billing_frequency || 'Quarterly'}</p></div>
              <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Standard Rate</p><p className="text-white text-sm font-semibold">${slaC.labor_rate || 100}/hr</p></div>
              {slaC.emergency_rate && <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Emergency Rate</p><p className="text-white text-sm font-semibold">${slaC.emergency_rate}/hr</p></div>}
              {slaC.maintenance_calls_per_year > 0 && <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Included Visits/Year</p><p className="text-white text-sm font-semibold">{slaC.maintenance_calls_per_year}</p></div>}
              {slaC.recurring_fee > 0 && <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Recurring Fee</p><p className="text-white text-sm font-semibold">${slaC.recurring_fee}/{slaC.billing_frequency || 'Quarterly'}</p></div>}
              {slaC.start_date && <div className="bg-[#0F1C2E] rounded-lg p-3 col-span-2"><p className="text-[#8A9AB0] text-xs mb-1">Term</p><p className="text-white text-sm font-semibold">{new Date(slaC.start_date).toLocaleDateString()} – {slaC.end_date ? new Date(slaC.end_date).toLocaleDateString() : 'TBD'}</p></div>}
            </div>
            {slaC.body && (
              <p className="text-[#D6E4F0] text-xs leading-relaxed whitespace-pre-wrap">{slaC.body
                .replace(/\{\{companyName\}\}/g, orgProfile?.company_name || proposal?.company || '')
                .replace(/\{\{clientName\}\}/g, proposal?.company || '')
                .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
                .replace(/\{\{responseTime\}\}/g, slaC.response_time_hours ? `${slaC.response_time_hours} hours` : 'as scheduled')
                .replace(/\{\{billingFrequency\}\}/g, slaC.billing_frequency || 'Quarterly')
                .replace(/\{\{laborRate\}\}/g, `${slaC.labor_rate || 100}`)
                .replace(/\{\{emergencyRate\}\}/g, `${slaC.emergency_rate || 150}`)
                .replace(/\{\{tierName\}\}/g, slaC.tier_name || slaC.name || '')
                .replace(/\{\{maintenanceCalls\}\}/g, `${slaC.maintenance_calls_per_year || 0}`)
                .replace(/\{\{initialFee\}\}/g, `${slaC.initial_fee || 0}`)
                .replace(/\{\{recurringFee\}\}/g, `${slaC.recurring_fee || 0}`)
              }</p>
            )}
            {accepted ? (
              <div className="mt-4 pt-4 border-t border-[#2a3d55]">
                <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Service Agreement Acceptance</p>
                <div className="grid grid-cols-2 gap-4">
                  <div><p className="text-[#8A9AB0] text-xs mb-1">Client Signature</p><div className="border-b border-[#2a3d55] h-8" /></div>
                  <div><p className="text-[#8A9AB0] text-xs mb-1">Date</p><div className="border-b border-[#2a3d55] h-8" /></div>
                  <div className="col-span-2"><p className="text-[#8A9AB0] text-xs mb-1">Printed Name</p><div className="border-b border-[#2a3d55] h-8" /></div>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-4 border-t border-red-800/40">
                <p className="text-red-400 text-xs font-semibold">This service agreement has been declined and will not be included in the signed document.</p>
              </div>
            )}
          </div>
          )
        })}

        {monitoringContracts.map((monC, idx) => {
          const accepted = monitoringAccepted[idx] !== false
          return (
          <div key={idx} className={`bg-[#1a2d45] rounded-xl p-6 transition-opacity duration-200 ${accepted ? '' : 'opacity-60'}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <h3 className="text-white font-bold text-lg">📡 {monC.name || 'Monitoring Contract'}</h3>
              <div className="flex items-center gap-2 shrink-0">
                {!accepted && <span className="bg-red-500/20 text-red-400 text-xs font-bold px-2 py-0.5 rounded">DECLINED</span>}
                <div className="flex rounded-lg overflow-hidden border border-[#2a3d55] text-xs font-semibold">
                  <button onClick={() => { const n = [...monitoringAccepted]; n[idx] = true; setMonitoringAccepted(n) }}
                    className={`px-3 py-1.5 transition-colors ${accepted ? 'bg-green-700 text-white' : 'bg-[#0F1C2E] text-[#8A9AB0] hover:text-white'}`}>Accept</button>
                  <button onClick={() => { const n = [...monitoringAccepted]; n[idx] = false; setMonitoringAccepted(n) }}
                    className={`px-3 py-1.5 transition-colors ${!accepted ? 'bg-red-700 text-white' : 'bg-[#0F1C2E] text-[#8A9AB0] hover:text-white'}`}>Decline</button>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Monthly Fee</p><p className="text-white text-sm font-semibold">${monC.monthly_fee || 49}/mo</p></div>
              <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Billing</p><p className="text-white text-sm font-semibold">{monC.billing_frequency || 'Monthly'}</p></div>
              {monC.monitored_systems && <div className="bg-[#0F1C2E] rounded-lg p-3 col-span-2"><p className="text-[#8A9AB0] text-xs mb-1">Monitored Systems</p><p className="text-white text-sm">{monC.monitored_systems}</p></div>}
              <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Escalation Contacts</p><p className="text-white text-sm font-semibold">{monC.escalation_contacts || 2}</p></div>
              {monC.start_date && <div className="bg-[#0F1C2E] rounded-lg p-3"><p className="text-[#8A9AB0] text-xs mb-1">Term</p><p className="text-white text-sm font-semibold">{new Date(monC.start_date).toLocaleDateString()} – {monC.end_date ? new Date(monC.end_date).toLocaleDateString() : 'TBD'}</p></div>}
            </div>
            {monC.body && (
              <p className="text-[#D6E4F0] text-xs leading-relaxed whitespace-pre-wrap">{monC.body
                .replace(/\{\{companyName\}\}/g, orgProfile?.company_name || proposal?.company || '')
                .replace(/\{\{clientName\}\}/g, proposal?.company || '')
                .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
                .replace(/\{\{monthlyFee\}\}/g, `${monC.monthly_fee || 49}`)
                .replace(/\{\{monitoredSystems\}\}/g, monC.monitored_systems || '')
                .replace(/\{\{billingFrequency\}\}/g, monC.billing_frequency || 'Monthly')
                .replace(/\{\{escalationContacts\}\}/g, `${monC.escalation_contacts || 2}`)
              }</p>
            )}
            {accepted ? (
              <div className="mt-4 pt-4 border-t border-[#2a3d55]">
                <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Monitoring Contract Acceptance</p>
                <div className="grid grid-cols-2 gap-4">
                  <div><p className="text-[#8A9AB0] text-xs mb-1">Client Signature</p><div className="border-b border-[#2a3d55] h-8" /></div>
                  <div><p className="text-[#8A9AB0] text-xs mb-1">Date</p><div className="border-b border-[#2a3d55] h-8" /></div>
                  <div className="col-span-2"><p className="text-[#8A9AB0] text-xs mb-1">Printed Name</p><div className="border-b border-[#2a3d55] h-8" /></div>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-4 border-t border-red-800/40">
                <p className="text-red-400 text-xs font-semibold">This monitoring contract has been declined and will not be included in the signed document.</p>
              </div>
            )}
          </div>
          )
        })}

        {hasContracts && (
          <div className="bg-[#1a2d45] rounded-xl p-6 border border-[#C8622A]/30">
            <h3 className="text-white font-bold text-lg mb-4">Your Commitment Summary</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-[#8A9AB0]">Project Total</span>
                <span className="text-white font-semibold">${fmt(grandTotal)}</span>
              </div>
              {slaContracts.map((c, i) => slaAccepted[i] !== false && (parseFloat(c.initial_fee) || 0) > 0 ? (
                <div key={i} className="flex justify-between text-sm">
                  <span className="text-[#8A9AB0]">{c.name || 'SLA'} — Setup Fee</span>
                  <span className="text-white">+${fmt(parseFloat(c.initial_fee))}</span>
                </div>
              ) : null)}
              <div className="border-t border-[#2a3d55] pt-3 flex justify-between items-baseline">
                <span className="text-white font-bold">Total at Signing</span>
                <span className="text-[#C8622A] font-bold text-xl">${fmt(totalUpfront)}</span>
              </div>
            </div>
            {(acceptedSlaRecurring.length > 0 || acceptedMonRecurring.length > 0) && (
              <div className="mt-4 pt-4 border-t border-[#2a3d55]">
                <p className="text-[#8A9AB0] text-xs font-semibold uppercase tracking-wide mb-3">Recurring Commitments</p>
                <div className="space-y-2">
                  {acceptedSlaRecurring.map((c, i) => (
                    <div key={i} className="flex justify-between text-sm">
                      <span className="text-[#8A9AB0]">{c.name || 'Service Agreement'}</span>
                      <span className="text-white">${fmt(parseFloat(c.recurring_fee))} / {c.billing_frequency || 'Quarterly'}</span>
                    </div>
                  ))}
                  {acceptedMonRecurring.map((c, i) => (
                    <div key={i} className="flex justify-between text-sm">
                      <span className="text-[#8A9AB0]">{c.name || 'Monitoring'}</span>
                      <span className="text-white">${fmt(parseFloat(c.monthly_fee))} / {c.billing_frequency || 'Month'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="bg-[#1a2d45] rounded-xl p-6">
          {signed ? (
            <div className="text-center py-4">
              <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4"><span className="text-green-400 text-3xl">✓</span></div>
              <h3 className="text-white font-bold text-xl mb-2">Proposal Accepted</h3>
              <p className="text-[#8A9AB0] text-sm">Signed by <span className="text-white font-semibold">{signerName}</span></p>
              <p className="text-[#8A9AB0] text-xs mt-1">{signedAt ? new Date(signedAt).toLocaleString() : ''}</p>
              <p className="text-[#8A9AB0] text-xs mt-4">Your contractor has been notified. Thank you for your business.</p>
              <button
                onClick={async () => {
                  try {
                    const doc = await generateSignedPDF(signerName, signedAt || new Date().toISOString(), lineItems, proposal, orgProfile, sections, { sla: slaAccepted, monitoring: monitoringAccepted })
                    await savePdf(doc, `Signed-Proposal-${proposal?.proposal_name || 'document'}.pdf`)
                  } catch (e) { alert('Error generating PDF. Please try again.') }
                }}
                className="mt-5 inline-flex items-center gap-2 bg-[#2a3d55] hover:bg-[#3a4d65] text-white px-5 py-2.5 rounded-lg text-sm font-semibold transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                Download Signed Copy
              </button>
            </div>
          ) : (
            <div>
              <h3 className="text-white font-bold text-lg mb-1">Accept & Sign</h3>
              <p className="text-[#8A9AB0] text-sm mb-6">
                By signing below, you agree to the terms of this proposal and authorize the work described above for the total amount of <span className="text-white font-semibold">${fmt(totalUpfront)}</span>.
              </p>
              <div className="space-y-4">
                <div>
                  <label className="text-[#8A9AB0] text-xs mb-2 block font-semibold uppercase tracking-wide">Full Name <span className="text-[#C8622A]">*</span></label>
                  <input type="text" value={signerName} onChange={e => setSignerName(e.target.value)} placeholder="Type your full legal name"
                    className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-4 py-3 text-base focus:outline-none focus:border-[#C8622A] placeholder-[#2a3d55]"
                    onKeyDown={e => e.key === 'Enter' && signerName.trim() && submitSignature()} />
                </div>
                {signerName.trim() && (
                  <div className="bg-[#0F1C2E] rounded-xl px-6 py-4 border border-[#2a3d55]">
                    <p className="text-[#8A9AB0] text-xs mb-2 uppercase tracking-wide font-semibold">Signature Preview</p>
                    <p className="text-white text-3xl" style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic' }}>{signerName}</p>
                    <p className="text-[#8A9AB0] text-xs mt-2">{new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                  </div>
                )}
                <div className="bg-[#0F1C2E] rounded-lg px-4 py-3 text-xs text-[#8A9AB0]">
                  <p>✓ Your signature will be timestamped and recorded</p>
                  <p>✓ A signed PDF copy will be generated and stored</p>
                  <p>✓ Your contractor will be notified immediately</p>
                  <p>✓ This constitutes a legally binding acceptance</p>
                </div>
                <button onClick={submitSignature} disabled={signing || !signerName.trim()}
                  className="w-full bg-[#C8622A] text-white py-4 rounded-xl text-base font-bold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                  {signing ? 'Signing & Generating Document...' : `I Agree & Sign — ${proposal?.proposal_name}`}
                </button>
                <p className="text-[#8A9AB0] text-xs text-center">
                  By clicking "I Agree & Sign" you are electronically signing this document. This signature is legally equivalent to a handwritten signature.
                </p>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-[#2a3d55] text-xs pb-4">Powered by ForgePt. · Secure electronic signature</p>
      </div>
    </div>
  )
}

// Part # on the signing page: links to the product's spec sheet when there is a safe link
function PartNumber({ item }) {
  const text = item.part_number_sku || '—'
  const href = item.part_number_sku ? safeSpecUrl(item.spec_sheet_url) : null
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">{text}</a>
    : text
}
