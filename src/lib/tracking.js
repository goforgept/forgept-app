// Order tracking numbers: several per order, each with a carrier. Links for known carriers are built
// here from the carrier + number (never taken from input); "Other" may carry a pasted link, which
// gets the same safety check as spec sheet links.
import { parseSpecUrl, safeSpecUrl } from './specSheet'

export const CARRIERS = ['UPS', 'FedEx', 'USPS', 'DHL', 'Other']

/** How the customer wants it shipped (proposal → order). Actual carriers live in the tracking list. */
export const SHIP_METHODS = ['Will Call', 'UPS Ground', 'FedEx Ground', 'FedEx Express', 'Freight', 'LTL', 'Company Truck']

const TRACK_URL = {
  UPS:   (n) => `https://www.ups.com/track?tracknum=${n}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  USPS:  (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`,
  DHL:   (n) => `https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=${n}`,
}

/** Tracking numbers are letters, digits and dashes; spaces are dropped. */
export const cleanTrackingNumber = (raw) => String(raw ?? '').replace(/\s+/g, '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 60)

/** Best guess at the carrier from the number's format (and the order's shipping method as a hint). */
export function guessCarrier(number, shippingMethod = '') {
  const n = cleanTrackingNumber(number).toUpperCase()
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return 'UPS'
  if (/^(94|93|92|95|420)\d{18,30}$/.test(n) || /^[A-Z]{2}\d{9}US$/.test(n)) return 'USPS'
  if (/^\d{10}$/.test(n)) return 'DHL'
  if (/^(\d{12}|\d{15}|\d{20})$/.test(n)) return 'FedEx'
  const m = String(shippingMethod).toLowerCase()
  if (m.includes('ups')) return 'UPS'
  if (m.includes('fedex')) return 'FedEx'
  return 'Other'
}

/** Link to the carrier's tracking page, or null. */
export function trackingUrl(entry) {
  const n = cleanTrackingNumber(entry?.number)
  if (!n) return null
  if (TRACK_URL[entry.carrier]) return TRACK_URL[entry.carrier](encodeURIComponent(n))
  return safeSpecUrl(entry.url)
}

/** Clean a list for saving: drops empty rows, normalizes numbers, checks "Other" links. */
export function normalizeTracking(list) {
  return (list || [])
    .map(e => {
      const number = cleanTrackingNumber(e.number)
      const carrier = CARRIERS.includes(e.carrier) ? e.carrier : 'Other'
      const url = carrier === 'Other' ? (parseSpecUrl(e.url).url || null) : null
      return { id: e.id || newTrackingId(), carrier, number, ...(url ? { url } : {}) }
    })
    .filter(e => e.number)
}

/** Stable id so line items can point at a tracking number ("shipped via"). */
export const newTrackingId = () => (globalThis.crypto?.randomUUID?.() || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`)

/** An order's tracking list (each with an id); falls back to the old single tracking_number field. */
export function readTracking(order) {
  if (Array.isArray(order?.tracking_numbers) && order.tracking_numbers.length) {
    return order.tracking_numbers.map((t, i) => ({ ...t, id: t.id || `t${i}` }))
  }
  const n = cleanTrackingNumber(order?.tracking_number)
  return n ? [{ id: 't0', carrier: guessCarrier(n, order?.shipping_method), number: n }] : []
}

/** The tracking entry a line item ships with, or null. */
export const trackingForItem = (order, item) => (item?.tracking_id && readTracking(order).find(t => t.id === item.tracking_id)) || null

/** Short label: "UPS 1Z999AA1…6784". */
export const trackingLabel = (t) => {
  const n = String(t?.number || '')
  return `${t?.carrier || ''} ${n.length > 14 ? `${n.slice(0, 8)}…${n.slice(-4)}` : n}`.trim()
}
