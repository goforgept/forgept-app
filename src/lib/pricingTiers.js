// Partner pricing tiers (manufacturers): each tier is a discount off MSRP, with optional
// per-category discounts (e.g. Hardware 40%, Software 20%). Products marked not discountable
// (training, services) always sell at MSRP. A registered deal adds extra points off MSRP.
import { supabase } from '../supabase'

/** The org's tiers, lowest discount first. [] if none (or the table isn't set up yet). */
export async function fetchTiers(orgId) {
  if (!orgId) return []
  const { data, error } = await supabase.from('pricing_tiers').select('*').eq('org_id', orgId)
    .order('sort_order', { ascending: true }).order('default_discount_percent', { ascending: true })
  if (error) return []
  return data || []
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null }

/** Discount % off MSRP for this product at this tier, plus any registered-deal points. */
export function discountFor(product, tier, extraPoints = 0) {
  if (!tier || product?.discountable === false) return 0
  const cat = (product?.category || '').trim().toLowerCase()
  const overrides = tier.category_discounts || {}
  const key = Object.keys(overrides).find(k => k.trim().toLowerCase() === cat)
  const base = key != null && num(overrides[key]) != null ? num(overrides[key]) : (num(tier.default_discount_percent) || 0)
  return Math.min(100, Math.max(0, base + (num(extraPoints) || 0)))
}

const round2 = (n) => Math.round(n * 100) / 100

// ── Subscriptions (manufacturer catalog) ──────────────────────────────────────
// A subscription product has an MSRP per prepaid term, stored as term_prices {"12": 500, "36": 1350, "60": 2100}
// (months → price). The quote bills the chosen term in full; it auto-renews for the same term.
export const SUBSCRIPTION_TERMS = [12, 36, 60]

/** {months: price} with only valid prices, shortest term first. {} if none. */
export function termPricesOf(obj) {
  const raw = obj?.term_prices
  const src = typeof raw === 'string' ? (() => { try { return JSON.parse(raw) } catch { return {} } })() : (raw || {})
  const out = {}
  Object.keys(src).map(Number).filter(m => m > 0).sort((a, b) => a - b).forEach(m => {
    const p = num(src[m])
    if (p > 0) out[m] = p
  })
  return out
}

/** Term prices for a subscription catalog product, or null if it isn't one. */
export function subscriptionTerms(product) {
  if (!product?.is_subscription) return null
  const t = termPricesOf(product)
  return Object.keys(t).length ? t : null
}

export const termLabel = (months) => {
  const m = Number(months)
  return m % 12 === 0 ? `${m / 12}-yr` : `${m}-mo`
}

/** 'YYYY-MM-DD' plus a number of months. */
export function addMonths(dateStr, months) {
  const d = new Date(`${dateStr}T12:00:00`)
  d.setMonth(d.getMonth() + Number(months || 0))
  return d.toISOString().split('T')[0]
}

/**
 * Proposal line pricing for a catalog product. With a tier and an MSRP the price is MSRP less
 * the tier discount; otherwise cost plus the product's markup (the old behaviour).
 * Subscription products price at the chosen term's MSRP (shortest term by default) and come back
 * marked recurring, with term_months and term_prices for the line.
 */
export function priceCatalogProduct(product, tier, extraPoints = 0, termMonths = null) {
  const terms = subscriptionTerms(product)
  if (terms) {
    const term = terms[termMonths] != null ? Number(termMonths) : Number(Object.keys(terms)[0])
    return { ...priceBase({ ...product, msrp: terms[term] }, tier, extraPoints), recurring: true, term_months: term, term_prices: terms }
  }
  return priceBase(product, tier, extraPoints)
}

/** The recurring/term fields to put on a BOM line from priceCatalogProduct's result ({} for normal products). */
export const subscriptionLineFields = (priced) => priced?.term_months
  ? { recurring: true, term_months: priced.term_months, term_prices: priced.term_prices }
  : {}

function priceBase(product, tier, extraPoints = 0) {
  const cost = num(product.your_cost) || 0
  const msrp = num(product.msrp)
  if (tier && msrp > 0) {
    const pct = discountFor(product, tier, extraPoints)
    const price = round2(msrp * (1 - pct / 100))
    return {
      your_cost_unit: cost ? String(cost) : '',
      msrp_unit: String(msrp),
      customer_price_unit: price.toFixed(2),
      // Keep markup consistent with the price so editing cost later doesn't jump the price unexpectedly
      markup_percent: cost > 0 ? ((price / cost - 1) * 100).toFixed(1) : '0',
      discount_percent: pct,
      pricing_status: 'Confirmed',
    }
  }
  const markup = num(product.default_markup_percent) || 35
  return {
    your_cost_unit: cost ? String(cost) : '',
    msrp_unit: msrp ? String(msrp) : '',
    customer_price_unit: cost > 0 ? (cost * (1 + markup / 100)).toFixed(2) : '',
    markup_percent: String(markup),
    discount_percent: null,
    pricing_status: cost > 0 ? 'Confirmed' : 'Needs Pricing',
  }
}

/** Discount shown on a quote line: how far its price sits below MSRP. */
export function lineDiscount(line) {
  const msrp = num(line.msrp_unit), price = num(line.customer_price_unit)
  if (!(msrp > 0) || price == null) return null
  return Math.round((1 - price / msrp) * 1000) / 10
}

/** Open (not won/lost/archived) current proposals for a client. */
export async function openProposalsForClient(clientId) {
  const { data } = await supabase.from('proposals').select('id, proposal_name, quote_number, status, pricing_tier_id')
    .eq('client_id', clientId).eq('is_current_revision', true).is('archived_at', null)
    .not('status', 'in', '("Won","Lost")')
  return data || []
}
