import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20'
import { ensureOrderForWon, isManufacturerOrg } from '../_shared/wonOrder.ts'

// Everything a logged-out visitor can do through a link: e-sign a proposal, see an RFQ,
// review a shared drawing. Each action checks the link's token here, on the server, so the
// database doesn't need "anyone can read" rules for these tables.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const validToken = (t: unknown): t is string => typeof t === 'string' && t.length >= 8 && t.length <= 200

// ── E-sign ───────────────────────────────────────────────────────────────────
// Fields the customer sees. Margin, cost and internal fields stay out.
const SIGN_COLS = 'id, proposal_name, company, client_name, client_email, scope_of_work, proposal_value, labor_items, signature_name, signature_at, org_id, lump_sum_pricing, hide_material_prices, hide_labor_breakdown, tax_rate, tax_exempt, signed_pdf_url, sla_contracts, monitoring_contracts, sla_contract, monitoring_contract, contract_acceptance, show_warranty, warranty_text, warranty_template_id, show_terms, terms_text'

async function signProposal(token: string) {
  const { data } = await db.from('proposals').select(SIGN_COLS).eq('signing_token', token).maybeSingle()
  return data
}

// Spec sheet links: looked up from the org's catalog by part number. Only plain http(s) links with a real
// domain are passed on; anything else is dropped. Missing column / any error → items unchanged.
function safeSpecUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || s.length > 2000 || !/^https?:\/\//i.test(s) || /[\s<>"'`\\]/.test(s)) return null
  try {
    const u = new URL(s)
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null
    if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(u.hostname)) return null
    return u.href
  } catch { return null }
}

async function withSpecSheets(orgId: string, items: any[]) {
  const parts = [...new Set(items.map(i => String(i.part_number_sku ?? '').trim()).filter(Boolean))]
  if (!orgId || !parts.length) return items
  const map = new Map<string, string>()
  // Integrators: Product Library; manufacturers: Catalog (read last, so it wins). A missing column adds nothing.
  for (const table of ['product_library', 'products']) {
    try {
      for (let i = 0; i < parts.length; i += 150) {
        const { data, error } = await db.from(table).select('part_number, spec_sheet_url, active')
          .eq('org_id', orgId).not('spec_sheet_url', 'is', null).in('part_number', parts.slice(i, i + 150))
        if (error) break
        for (const r of [...(data || [])].sort((a: any, b: any) => Number(a.active !== false) - Number(b.active !== false))) {
          const href = safeSpecUrl(r.spec_sheet_url)
          if (href) map.set(String(r.part_number).trim().toLowerCase(), href)
        }
      }
    } catch { /* skip this table */ }
  }
  return items.map(i => ({ ...i, spec_sheet_url: map.get(String(i.part_number_sku ?? '').trim().toLowerCase()) || null }))
}

// Clean quote layout on the signed copy: full product descriptions from the org's catalog by part number.
// Same tables as withSpecSheets; a missing column or any error → items unchanged.
async function withDescriptions(orgId: string, items: any[]) {
  const parts = [...new Set(items.map(i => String(i.part_number_sku ?? '').trim()).filter(Boolean))]
  if (!orgId || !parts.length) return items
  const map = new Map<string, string>()
  for (const table of ['product_library', 'products']) {
    try {
      for (let i = 0; i < parts.length; i += 150) {
        const { data, error } = await db.from(table).select('part_number, description, active')
          .eq('org_id', orgId).not('description', 'is', null).in('part_number', parts.slice(i, i + 150))
        if (error) break
        for (const r of [...(data || [])].sort((a: any, b: any) => Number(a.active !== false) - Number(b.active !== false))) {
          const d = typeof r.description === 'string' ? r.description.trim() : ''
          if (d) map.set(String(r.part_number).trim().toLowerCase(), d.slice(0, 4000))
        }
      }
    } catch { /* skip this table */ }
  }
  return items.map(i => ({ ...i, description: map.get(String(i.part_number_sku ?? '').trim().toLowerCase()) || null }))
}

// The org's logo as a short-lived link the signer's browser can load into the PDF. logo_url is either a
// full URL or a path in the assets bucket (read from the org's own profile, never from the request).
async function logoLink(raw: unknown): Promise<string | null> {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const v = raw.trim()
  if (/^https?:\/\//i.test(v)) return v
  if (v.includes('..') || v.startsWith('/')) return null
  try {
    const aws = new AwsClient({ accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!, secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!, service: 's3', region: 'auto' })
    const signed = await aws.sign(new Request(`https://${Deno.env.get('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/forgept-assets/${v}`), { aws: { signQuery: true, expiresIn: 3600 } } as any)
    return signed.url
  } catch { return null }
}

async function signLoad(token: string) {
  const proposal = await signProposal(token)
  if (!proposal) return json({ error: 'This signing link is invalid or has expired.' }, 404)
  const [items, sections, locations, orgProf, org, tier] = await Promise.all([
    db.from('bom_line_items').select('id, item_name, part_number_sku, quantity, unit, customer_price_unit, customer_price_total, msrp_unit, section_id').eq('proposal_id', proposal.id),
    db.from('proposal_sections').select('*').eq('proposal_id', proposal.id).order('sort_order', { ascending: true }),
    db.from('proposal_locations').select('*').eq('proposal_id', proposal.id).order('sort_order', { ascending: true }),
    db.from('profiles').select('terms_and_conditions, about_us, company_name, logo_url, primary_color').eq('org_id', proposal.org_id).limit(1).maybeSingle(),
    db.from('organizations').select('warranty_templates').eq('id', proposal.org_id).maybeSingle(),
    // Manufacturer partner quotes: the tier and registered deal shown on the quote (absent until the tiers SQL has run)
    db.from('proposals').select('deal_reg_number, deal_reg_points, pricing_tiers(name)').eq('id', proposal.id).maybeSingle(),
  ])
  // Quote Layout (Settings → Proposals) and the fields the Clean layout prints. Separate, tolerant queries:
  // if any column is missing the signed copy falls back to the classic layout instead of breaking the page.
  const [layout, quoteInfo, address] = await Promise.all([
    db.from('organizations').select('pdf_header_style, pdf_color_headers, doc_font').eq('id', proposal.org_id).maybeSingle(),
    db.from('proposals').select('quote_number, contract_number, quote_expires_at, rep_name, rep_title, rep_email, rep_phone').eq('id', proposal.id).maybeSingle(),
    db.from('profiles').select('bill_to_address, bill_to_city, bill_to_state, bill_to_zip, license_number').eq('org_id', proposal.org_id).limit(1).maybeSingle(),
  ])
  const clean = !layout.error && layout.data?.pdf_header_style === 'clean'
  let lineItems = await withSpecSheets(proposal.org_id, items.data || [])
  if (clean) lineItems = await withDescriptions(proposal.org_id, lineItems)
  const logo = await logoLink(orgProf.data?.logo_url)
  const t = tier.error ? null : tier.data
  const partnerPricing = t?.pricing_tiers?.name
    ? { tier_name: t.pricing_tiers.name, deal_reg_number: t.deal_reg_number || null, deal_reg_points: t.deal_reg_points || null }
    : null
  return json({
    partnerPricing,
    proposal,
    items: lineItems,
    sections: sections.data || [],
    locations: locations.data || [],
    orgProfile: {
      ...(orgProf.data || {}), logo_url: logo, warranty_templates: org.data?.warranty_templates || [],
      ...(clean ? { pdf_header_style: 'clean', pdf_color_headers: layout.data?.pdf_color_headers, doc_font: layout.data?.doc_font, ...(address.error ? {} : address.data || {}) } : {}),
    },
    quoteInfo: clean && !quoteInfo.error ? quoteInfo.data || null : null,
  })
}

function clientIp(req: Request) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
}

async function uploadSignedPdf(orgId: string, proposalId: string, b64: string): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    if (bytes.length > 15 * 1024 * 1024 || String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') return null
    const aws = new AwsClient({ accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!, secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!, service: 's3', region: 'auto' })
    // Under the org's folder so staff can open it from the proposal
    const path = `${orgId}/signed/${proposalId}-${Date.now()}.pdf`
    const res = await aws.fetch(`https://${Deno.env.get('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/forgept-documents/${path}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: bytes,
    })
    if (!res.ok) { console.error('signed PDF upload failed', res.status, await res.text()); return null }
    return path
  } catch (e) { console.error('signed PDF upload error', e); return null }
}

async function signSubmit(req: Request, token: string, body: any) {
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : ''
  if (!name) return json({ error: 'Please type your full name to sign.' }, 400)
  const proposal = await signProposal(token)
  if (!proposal) return json({ error: 'This signing link is invalid or has expired.' }, 404)
  if (proposal.signature_at) return json({ error: 'This proposal has already been signed.', signed_at: proposal.signature_at }, 409)

  const now = new Date().toISOString()
  const ip = clientIp(req)
  const acceptance = {
    sla: Array.isArray(body.acceptance?.sla) ? body.acceptance.sla.map(Boolean) : [],
    monitoring: Array.isArray(body.acceptance?.monitoring) ? body.acceptance.monitoring.map(Boolean) : [],
  }
  const pdfPath = typeof body.pdfBase64 === 'string' && body.pdfBase64 ? await uploadSignedPdf(proposal.org_id, proposal.id, body.pdfBase64) : null

  // Only an unsigned proposal can be signed (guards against two submits racing)
  const { data: updated, error } = await db.from('proposals').update({
    signature_name: name, signature_at: now, signature_ip: ip, status: 'Won',
    contract_acceptance: acceptance,
    ...(pdfPath ? { signed_pdf_url: pdfPath } : {}),
  }).eq('id', proposal.id).is('signature_at', null).select('id')
  if (error) { console.error('sign update failed', error); return json({ error: 'Could not save your signature. Please try again.' }, 500) }
  if (!updated?.length) return json({ error: 'This proposal has already been signed.' }, 409)

  await db.from('activities').insert({
    proposal_id: proposal.id, org_id: proposal.org_id, type: 'note', source: 'system',
    title: `Proposal signed by ${name} · IP: ${ip}${pdfPath ? ' · Signed PDF stored' : ''}`,
  })
  // Manufacturers: a signed (Won) quote becomes an order on the Orders page
  try {
    if (await isManufacturerOrg(db, proposal.org_id)) {
      const res = await ensureOrderForWon(db, proposal.id)
      if (res.error) console.error('won order:', res.error)
    }
  } catch (e) { console.error('won order error', e) }
  return json({ success: true, signed_at: now })
}

// ── RFQ (vendor quote request) ───────────────────────────────────────────────
async function rfqLoad(token: string) {
  const { data: rfq } = await db.from('rfq_requests').select('*').eq('token', token).maybeSingle()
  if (!rfq) return json({ error: 'This RFQ link is invalid or has expired.' }, 404)
  const ids: string[] = Array.isArray(rfq.line_item_ids) ? rfq.line_item_ids : []
  const [{ data: proposal }, { data: items }] = await Promise.all([
    db.from('proposals').select('id, proposal_name, company').eq('id', rfq.proposal_id).maybeSingle(),
    ids.length
      ? db.from('bom_line_items').select('id, item_name, part_number_sku, manufacturer, quantity, unit').in('id', ids).eq('proposal_id', rfq.proposal_id)
      : Promise.resolve({ data: [] }),
  ])
  return json({ rfq, proposal, items: items || [] })
}

// ── Shared drawing review ────────────────────────────────────────────────────
type Pkg = { id: string, org_id: string, proposal_id: string, share_pin: string | null, share_expires_at: string | null }

/** The package for a review link, after checking expiry and PIN. Returns a Response on failure. */
async function reviewPackage(token: string, pin: unknown): Promise<{ pkg: any } | { fail: Response }> {
  const { data: pkg } = await db.from('drawing_packages').select('*').eq('share_token', token).maybeSingle()
  if (!pkg) return { fail: json({ error: 'This link is invalid or has expired.' }, 404) }
  if (pkg.share_expires_at && new Date(pkg.share_expires_at) < new Date()) {
    return { fail: json({ error: 'This review link has expired. Please contact the sender for a new link.' }, 410) }
  }
  if (pkg.share_pin && String(pin ?? '') !== String(pkg.share_pin)) {
    // Slow down guessing
    if (pin != null && pin !== '') await new Promise(r => setTimeout(r, 1500))
    const { data: brand } = await db.rpc('share_branding', { p_token: token }).maybeSingle()
    return { fail: json({ needsPin: true, pinError: pin != null && pin !== '', orgProfile: brand || null }, 401) }
  }
  return { pkg }
}

async function reviewLoad(token: string, pin: unknown) {
  const r = await reviewPackage(token, pin)
  if ('fail' in r) return r.fail
  const { share_pin: _pin, ...pkg } = r.pkg as Pkg & Record<string, unknown>

  const { data: sheets } = await db.from('drawing_sheets').select('*').eq('proposal_id', pkg.proposal_id).order('sort_order', { ascending: true })
  const sheetIds = (sheets || []).map((s: any) => s.id)
  const [placements, brand, comments, rooms, cables] = await Promise.all([
    sheetIds.length
      ? db.from('drawing_placements').select('*, global_products(id, name, part_number, manufacturer, category, specs)').in('drawing_sheet_id', sheetIds).order('created_at', { ascending: true })
      : Promise.resolve({ data: [] }),
    db.rpc('share_branding', { p_token: token }).maybeSingle(),
    db.from('drawing_review_comments').select('*').eq('share_token', token).order('created_at', { ascending: true }),
    db.from('rooms').select('id, name, room_type, x, y, drawing_sheet_id, label_scale').eq('proposal_id', pkg.proposal_id),
    sheetIds.length ? db.from('cable_runs').select('id, cable_type, from_placement_id, to_placement_id, points').in('drawing_sheet_id', sheetIds) : Promise.resolve({ data: [] }),
  ])
  const placementIds = (placements.data || []).map((p: any) => p.id)
  const roomIds = (rooms.data || []).map((r: any) => r.id)
  const [placementComps, racks] = await Promise.all([
    placementIds.length ? db.from('placement_components').select('placement_id, component_type, name, quantity').in('placement_id', placementIds) : Promise.resolve({ data: [] }),
    roomIds.length ? db.from('racks').select('*').in('room_id', roomIds).order('sort_order').order('created_at') : Promise.resolve({ data: [] }),
  ])
  const rackIds = (racks.data || []).map((r: any) => r.id)
  const { data: rackItems } = rackIds.length
    ? await db.from('rack_items').select('*, global_products(name, part_number, manufacturer, category)').in('rack_id', rackIds).order('u_start')
    : { data: [] }
  const rackItemIds = (rackItems || []).map((r: any) => r.id)
  const { data: rackItemComps } = rackItemIds.length
    ? await db.from('rack_item_components').select('rack_item_id, name, component_type, quantity').in('rack_item_id', rackItemIds)
    : { data: [] }

  return json({
    pkg, sheets: sheets || [], placements: placements.data || [], orgProfile: brand.data || null,
    comments: comments.data || [], rooms: rooms.data || [], cableRuns: cables.data || [],
    placementComps: placementComps.data || [], racks: racks.data || [], rackItems: rackItems || [], rackItemComps: rackItemComps || [],
  })
}

async function reviewComment(token: string, body: any) {
  const r = await reviewPackage(token, body.pin)
  if ('fail' in r) return r.fail
  const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 4000) : ''
  if (!comment) return json({ error: 'Note is empty' }, 400)
  // The sheet must belong to this shared drawing
  const { data: sheet } = await db.from('drawing_sheets').select('id').eq('id', body.sheet_id).eq('proposal_id', r.pkg.proposal_id).maybeSingle()
  if (!sheet) return json({ error: 'Unknown sheet' }, 400)
  const { data, error } = await db.from('drawing_review_comments').insert({
    share_token: token, sheet_id: sheet.id,
    x: Number(body.x) || 0, y: Number(body.y) || 0,
    comment, author_name: typeof body.author_name === 'string' ? body.author_name.trim().slice(0, 200) || null : null,
  }).select().single()
  if (error) { console.error('review comment insert failed', error); return json({ error: 'Could not save the note' }, 500) }
  return json({ comment: data })
}

async function reviewCommentDelete(token: string, body: any) {
  const r = await reviewPackage(token, body.pin)
  if ('fail' in r) return r.fail
  await db.from('drawing_review_comments').delete().eq('id', body.id).eq('share_token', token)
  return json({ success: true })
}

async function reviewApprove(token: string, body: any) {
  const r = await reviewPackage(token, body.pin)
  if ('fail' in r) return r.fail
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : ''
  if (!name) return json({ error: 'Name required' }, 400)
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
  const { data, error } = await db.rpc('approve_shared_package', { p_token: token, p_name: name, p_title: title })
  if (error) { console.error('approve failed', error); return json({ error: 'Approval failed. Please try again.' }, 500) }
  if (!data) return json({ error: 'This review link is no longer valid or has expired.' }, 410)
  return json({ success: true })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const body = await req.json().catch(() => ({}))
    const { action, token } = body || {}
    if (!validToken(token)) return json({ error: 'Invalid link.' }, 400)
    switch (action) {
      case 'sign_load':             return await signLoad(token)
      case 'sign_submit':           return await signSubmit(req, token, body)
      case 'rfq_load':              return await rfqLoad(token)
      case 'review_load':           return await reviewLoad(token, body.pin)
      case 'review_comment':        return await reviewComment(token, body)
      case 'review_comment_delete': return await reviewCommentDelete(token, body)
      case 'review_approve':        return await reviewApprove(token, body)
      default:                      return json({ error: 'Unknown action' }, 400)
    }
  } catch (e) {
    console.error('public-link error', e)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
})
