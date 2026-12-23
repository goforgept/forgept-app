// Spec sheet links on catalog products. The link lives only on the product; proposals look it up
// by part number when the PDF / signing page is built, so adding a link later updates old quotes too.
// Every link is checked when saved AND again before it's used: only plain http(s) web addresses.
import { supabase } from '../supabase'

const MAX_LEN = 2000

/** Raw input → { url } (normalized) or { error }. Blank → { url: null }. Adds https:// when the scheme is left off. */
export function parseSpecUrl(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return { url: null }
  if (s.length > MAX_LEN) return { error: 'Link is too long' }
  if (/[\s<>"'`\\]/.test(s) || [...s].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return { error: 'Link has spaces or characters that aren’t allowed' }
  // No scheme at all ("axis.com/spec.pdf") → assume https. Any other scheme (javascript:, data:, ftp:…) is rejected below.
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`
  let u
  try { u = new URL(withScheme) } catch { return { error: 'That isn’t a valid web address' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Link must start with https://' }
  if (u.username || u.password) return { error: 'Links with a username or password aren’t allowed' }
  // A real domain name (URL() already punycodes international names); bare IPs and "localhost" are refused
  if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(u.hostname)) return { error: 'That isn’t a valid website address' }
  const href = u.href
  if (href.length > MAX_LEN) return { error: 'Link is too long' }
  return { url: href }
}

/** Re-check a stored link before rendering it. Returns the safe href or null (never adds a scheme). */
export function safeSpecUrl(stored) {
  if (!stored || !/^https?:\/\//i.test(String(stored).trim())) return null
  const { url } = parseSpecUrl(stored)
  return url || null
}

/** "https://www.axis.com/files/x.pdf" → "axis.com" (for showing where a link goes). */
export function specDomain(stored) {
  const href = safeSpecUrl(stored)
  if (!href) return ''
  return new URL(href).hostname.replace(/^www\./i, '')
}

/** Error message for a typed link, or null when it's empty or fine. */
export const specLinkError = (value) => {
  const v = String(value ?? '').trim()
  return v ? (parseSpecUrl(v).error || null) : null
}

const partKey = (p) => String(p ?? '').trim().toLowerCase()

/** Map of lower-cased part number → safe spec sheet URL for an org's catalog. Empty map on any error. */
export async function fetchSpecSheetMap(orgId, partNumbers) {
  const map = new Map()
  const parts = [...new Set((partNumbers || []).map(p => String(p ?? '').trim()).filter(Boolean))]
  if (!orgId || !parts.length) return map
  // Integrators keep products in the Product Library, manufacturers in the Catalog. Product Library is read
  // first so a Catalog link (if both have the part) wins. Each table is optional: a missing column just adds nothing.
  for (const table of ['product_library', 'products']) {
    try {
      for (let i = 0; i < parts.length; i += 150) {
        const { data, error } = await supabase.from(table)
          .select('part_number, spec_sheet_url, active')
          .eq('org_id', orgId).not('spec_sheet_url', 'is', null).in('part_number', parts.slice(i, i + 150))
        if (error) break
        // Active products win over deleted ones with the same part number
        for (const r of [...(data || [])].sort((a, b) => Number(a.active !== false) - Number(b.active !== false))) {
          const href = safeSpecUrl(r.spec_sheet_url)
          if (href) map.set(partKey(r.part_number), href)
        }
      }
    } catch { /* column missing or offline → no links from this table */ }
  }
  return map
}

export const specUrlFor = (map, partNumber) => map?.get(partKey(partNumber)) || null

/** Map of lower-cased part number → product description (Catalog wins over Product Library). Empty map on any error. */
export async function fetchDescriptionMap(orgId, partNumbers) {
  const map = new Map()
  const parts = [...new Set((partNumbers || []).map(p => String(p ?? '').trim()).filter(Boolean))]
  if (!orgId || !parts.length) return map
  for (const table of ['product_library', 'products']) {
    try {
      for (let i = 0; i < parts.length; i += 150) {
        const { data, error } = await supabase.from(table)
          .select('part_number, description, active')
          .eq('org_id', orgId).not('description', 'is', null).in('part_number', parts.slice(i, i + 150))
        if (error) break
        for (const r of [...(data || [])].sort((a, b) => Number(a.active !== false) - Number(b.active !== false))) {
          const d = String(r.description || '').replace(/\r\n?/g, '\n').trim()
          if (d) map.set(partKey(r.part_number), d)
        }
      }
    } catch { /* column missing or offline → no descriptions from this table */ }
  }
  return map
}

export const descriptionFor = (map, partNumber) => map?.get(partKey(partNumber)) || null

// ── PDF (jspdf-autotable) ───────────────────────────────────────────────────
export const PDF_LINK_RGB = [37, 99, 235]

/** Part # cell: blue + clickable when there's a safe link, plain text otherwise. */
export function pdfPartCell(text, url) {
  const href = safeSpecUrl(url)
  return href ? { content: text, styles: { textColor: PDF_LINK_RGB }, specUrl: href } : text
}

/** autoTable didDrawCell hook that turns those cells into links. */
export function pdfLinkHook(doc) {
  return (data) => {
    const href = data.section === 'body' && data.cell?.raw?.specUrl
    if (href) doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url: href })
  }
}
