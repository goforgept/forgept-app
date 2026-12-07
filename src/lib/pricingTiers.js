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

/**
 * Proposal line pricing for a catalog product. With a tier and an MSRP the price is MSRP less
 * the tier discount; otherwise cost plus the product's markup (the old behaviour).
 */
export function priceCatalogProduct(product, tier, extraPoints = 0) {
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
