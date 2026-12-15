// Custom widgets: what each data source offers, and how a widget's settings turn rows into numbers.
// A custom widget is only settings (no code, no queries); it reads the same data the dashboard
// already loaded for this person, so it can never show more than they're allowed to see.
import { pval, periodStart, localDate, money, moneyShort, C, SERIES, DAY, PERIODS } from '../util'

const d = (v) => (v ? localDate(v) : null)
const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))
const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/_/g, ' ') : null)

/** person id → display name; deactivated people are marked as former */
export const nameMap = (profiles) => new Map((profiles || []).map(p => [p.id, `${p.full_name || p.email || 'Unknown'}${p.deactivated_at ? ' (former)' : ''}`]))

export const SOURCES = {
  proposals: {
    label: 'Proposals', needs: [], rows: (data) => data.proposals || [],
    dates: {
      created_at: { label: 'Created', get: r => d(r.created_at) },
      sent_at: { label: 'Sent', get: r => d(r.sent_at) },
      closed: { label: 'Closed (won or lost)', get: r => (r.status === 'Won' || r.status === 'Lost') ? d(r.updated_at) : null },
      close_date: { label: 'Expected close', get: r => d(r.close_date) },
    },
    measures: {
      value: { label: 'Value', kind: 'money', get: r => pval(r) },
      margin: { label: 'Gross margin $', kind: 'money', get: r => num(r.total_gross_margin_dollars) },
      cost: { label: 'Cost', kind: 'money', get: r => num(r.total_your_cost) },
      margin_pct: { label: 'Gross margin %', kind: 'pct', avgOnly: true, get: r => num(r.total_gross_margin_percent) },
      msrp: { label: 'MSRP (list value)', kind: 'money', get: r => num(r.msrp_total) },
    },
    dims: {
      status: { label: 'Status', get: r => r.status },
      rep: { label: 'Rep', get: (r, names) => names.get(r.user_id) || r.rep_name },
      client: { label: 'Client', get: r => r.company || r.client_name },
    },
    person: { label: 'Rep', get: r => r.user_id },
  },
  invoices: {
    label: 'Invoices', needs: ['invoices'], rows: (data) => data.invoices || [],
    dates: {
      issued_date: { label: 'Issued', get: r => d(r.issued_date) },
      due_date: { label: 'Due', get: r => d(r.due_date) },
      created_at: { label: 'Created', get: r => d(r.created_at) },
    },
    measures: {
      total: { label: 'Invoice total', kind: 'money', get: r => num(r.total) },
      balance_due: { label: 'Balance due', kind: 'money', get: r => num(r.balance_due) },
      amount_paid: { label: 'Amount paid', kind: 'money', get: r => num(r.amount_paid) },
    },
    dims: { status: { label: 'Status', get: r => r.status } },
  },
  purchaseOrders: {
    label: 'Purchase orders', needs: ['purchaseOrders'], rows: (data) => data.purchaseOrders || [],
    dates: { created_at: { label: 'Created', get: r => d(r.created_at) } },
    measures: { total_amount: { label: 'PO total', kind: 'money', get: r => num(r.total_amount) } },
    dims: {
      status: { label: 'Status', get: r => r.status },
      vendor: { label: 'Vendor', get: r => r.vendor_name },
    },
  },
  jobs: {
    label: 'Jobs', needs: ['jobs'], ops: true, rows: (data) => data.jobs || [],
    dates: {
      created_at: { label: 'Created', get: r => d(r.created_at) },
      start_date: { label: 'Start date', get: r => d(r.start_date) },
      end_date: { label: 'End date', get: r => d(r.end_date) },
    },
    measures: {},
    dims: {
      status: { label: 'Status', get: r => r.status },
      client: { label: 'Client', get: r => r.clients?.company },
      pm: { label: 'Project manager', get: (r, names) => names.get(r.assigned_pm) },
    },
    person: { label: 'Project manager', get: r => r.assigned_pm },
  },
  tickets: {
    label: 'Service tickets', needs: ['tickets'], ops: true, rows: (data) => data.tickets || [],
    dates: {
      created_at: { label: 'Created', get: r => d(r.created_at) },
      scheduled_date: { label: 'Scheduled', get: r => d(r.scheduled_date) },
    },
    measures: { duration_hours: { label: 'Scheduled hours', kind: 'hours', get: r => num(r.duration_hours) } },
    dims: {
      status: { label: 'Status', get: r => r.status },
      priority: { label: 'Priority', get: r => r.priority },
      tech: { label: 'Tech', get: (r, names) => names.get(r.assigned_tech_id) },
      client: { label: 'Client', get: r => r.clients?.company },
    },
    person: { label: 'Tech', get: r => r.assigned_tech_id },
  },
  activities: {
    label: 'Activities (calls, emails, meetings, notes)', short: 'Activities', needs: ['activities'], rows: (data) => data.activities || [],
    dates: { created_at: { label: 'Logged', get: r => d(r.created_at) } },
    measures: {},
    dims: {
      type: { label: 'Type', get: r => cap(r.type) },
      person: { label: 'Person', get: (r, names) => names.get(r.user_id) },
    },
    person: { label: 'Person', get: r => r.user_id },
  },
}

export const RANGES = {
  dashboard: 'Dashboard period', all: 'All time', mtd: 'Month to date', qtd: 'Quarter to date', ytd: 'Year to date',
  last_30: 'Last 30 days', last_90: 'Last 90 days', last_365: 'Last 12 months',
}

export const DISPLAYS = {
  number: { label: 'Big number', icon: '#' },
  bar: { label: 'Bar chart', icon: '▮' },
  line: { label: 'Line (by month)', icon: '╱' },
  donut: { label: 'Donut', icon: '◔' },
  table: { label: 'Table', icon: '☰' },
}

/** Colors people can pick: the dashboard's series colors in their fixed order, then brand and neutral. */
export const SWATCHES = [
  { name: 'Blue', hex: SERIES[0] }, { name: 'Orange', hex: SERIES[1] }, { name: 'Teal', hex: SERIES[2] },
  { name: 'Violet', hex: SERIES[3] }, { name: 'Amber', hex: SERIES[4] }, { name: 'Pink', hex: SERIES[5] },
  { name: 'Indigo', hex: SERIES[6] }, { name: 'Green', hex: SERIES[7] },
  { name: 'Forge orange', hex: C.brand }, { name: 'Slate', hex: C.slate },
]
const SWATCH_SET = new Set(SWATCHES.map(s => s.hex))

export const sourceAllowed = (key, env) => !!SOURCES[key] && (!SOURCES[key].ops || !!env?.canSeeOps)
export const needsFor = (cfg) => SOURCES[cfg?.source]?.needs || []

export function defaultCfg(source = 'proposals') {
  const s = SOURCES[source]
  const firstMoney = Object.keys(s.measures).find(k => !s.measures[k].avgOnly)
  return {
    title: '', source,
    measure: firstMoney || 'count', agg: 'sum',
    dateField: Object.keys(s.dates)[0], range: 'dashboard',
    statuses: [], person: '',
    groupBy: s.dims.status ? 'status' : Object.keys(s.dims)[0] || 'none',
    display: 'bar', color: SWATCHES[0].hex, colors: {}, limit: 8,
  }
}

/** Keep only settings that make sense for the source (saved layouts are untrusted input). */
export function sanitizeCfg(raw) {
  const src = SOURCES[raw?.source] ? raw.source : 'proposals'
  const s = SOURCES[src], base = defaultCfg(src), c = { ...base, ...(raw || {}), source: src }
  if (c.measure !== 'count' && !s.measures[c.measure]) c.measure = base.measure
  if (s.measures[c.measure]?.avgOnly) c.agg = 'avg'
  if (!['sum', 'avg'].includes(c.agg)) c.agg = 'sum'
  if (!s.dates[c.dateField]) c.dateField = base.dateField
  if (!RANGES[c.range]) c.range = 'dashboard'
  if (c.groupBy !== 'none' && c.groupBy !== 'month' && !s.dims[c.groupBy]) c.groupBy = base.groupBy
  if (!DISPLAYS[c.display]) c.display = 'bar'
  // Shapes that need a particular grouping
  if (c.display === 'number') c.groupBy = 'none'
  if (c.display === 'line') c.groupBy = 'month'
  if (c.display === 'donut' && (c.groupBy === 'none' || c.groupBy === 'month')) c.groupBy = base.groupBy !== 'none' ? base.groupBy : Object.keys(s.dims)[0]
  if ((c.display === 'bar' || c.display === 'table') && c.groupBy === 'none') c.groupBy = 'month'
  c.title = String(c.title || '').slice(0, 60)
  c.statuses = Array.isArray(c.statuses) ? c.statuses.map(String).slice(0, 30) : []
  c.person = typeof c.person === 'string' ? c.person : ''
  c.color = SWATCH_SET.has(c.color) ? c.color : SWATCHES[0].hex
  c.colors = Object.fromEntries(Object.entries(c.colors && typeof c.colors === 'object' ? c.colors : {}).filter(([k, v]) => SWATCH_SET.has(v) && String(k).length <= 120).slice(0, 40))
  c.limit = [5, 8, 10, 20].includes(Number(c.limit)) ? Number(c.limit) : 8
  return c
}

/** A title from the settings when the person didn't type one: "Proposals · value by status". */
export function autoTitle(c) {
  const s = SOURCES[c.source]
  const what = c.measure === 'count' ? 'count' : `${c.agg === 'avg' ? 'average ' : ''}${s.measures[c.measure]?.label.toLowerCase()}`
  const by = c.groupBy === 'month' ? ' by month' : c.groupBy !== 'none' ? ` by ${s.dims[c.groupBy]?.label.toLowerCase()}` : ''
  return `${s.short || s.label} · ${what}${by}`
}

export const kindOf = (c) => (c.measure === 'count' ? 'count' : SOURCES[c.source].measures[c.measure]?.kind || 'count')

export function fmtValue(v, kind, short = false) {
  if (v == null || isNaN(v)) return '—'
  if (kind === 'money') return short ? moneyShort(v) : money(v)
  if (kind === 'pct') return `${v.toFixed(1)}%`
  if (kind === 'hours') return `${(Math.round(v * 10) / 10).toLocaleString('en-US')} h`
  return Math.round(v).toLocaleString('en-US')
}

function rangeStart(range, period) {
  const r = range === 'dashboard' ? period : range
  if (r === 'last_365') return new Date(Date.now() - 365 * DAY)
  return periodStart(r)
}

const monthKey = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }) }

/** Distinct status values in a source's data, for the filter. */
export function statusOptions(c, data) {
  const s = SOURCES[c.source]
  if (!s?.dims.status) return []
  return [...new Set(s.rows(data).map(r => r.status).filter(Boolean).map(String))].sort()
}

/** Turn settings + data into { total, count, rows: [{ key, label, value }], kind, other } */
export function compute(c, data, period) {
  const s = SOURCES[c.source]
  const names = nameMap(data.profiles)
  const getDate = s.dates[c.dateField]?.get || (() => null)
  const start = rangeStart(c.range, period)
  const statuses = new Set(c.statuses)
  const m = c.measure === 'count' ? null : s.measures[c.measure]
  const avg = !!m && (c.agg === 'avg' || m.avgOnly)

  const rows = s.rows(data).filter(r => {
    if (start) { const dt = getDate(r); if (!dt || dt < start) return false }
    if (statuses.size && !statuses.has(String(r.status))) return false
    if (c.person && s.person && s.person.get(r) !== c.person) return false
    return true
  })

  const acc = new Map()
  const all = { sum: 0, n: 0 }
  const add = (b, v) => { b.sum += v; b.n += 1 }
  for (const r of rows) {
    const v = m ? m.get(r) : 1
    if (v == null) continue
    add(all, v)
    let key
    if (c.groupBy === 'month') { const dt = getDate(r); if (!dt) continue; key = monthKey(dt) }
    else if (c.groupBy !== 'none') key = s.dims[c.groupBy].get(r, names) || 'None'
    else continue
    if (!acc.has(key)) acc.set(key, { sum: 0, n: 0 })
    add(acc.get(key), v)
  }
  const val = (b) => (avg ? (b.n ? b.sum / b.n : null) : b.sum)

  let out = [...acc.entries()].map(([key, b]) => ({ key, label: key, value: val(b), n: b.n }))
  let other = null
  if (c.groupBy === 'month') {
    // Continuous months (no gaps), at most the 24 most recent
    const keys = out.map(r => r.key).sort()
    if (keys.length) {
      const first = start ? monthKey(start) : keys[0]
      const [fy, fm] = (keys[0] < first ? keys[0] : first).split('-').map(Number)
      const last = keys[keys.length - 1] > monthKey(new Date()) ? keys[keys.length - 1] : monthKey(new Date())
      const filled = []
      for (let y = fy, mo = fm; `${y}-${String(mo).padStart(2, '0')}` <= last; mo === 12 ? (y++, mo = 1) : mo++) {
        const k = `${y}-${String(mo).padStart(2, '0')}`
        filled.push(out.find(r => r.key === k) || { key: k, value: avg ? null : 0, n: 0 })
      }
      out = filled.slice(-24).map(r => ({ ...r, label: monthLabel(r.key) }))
    }
  } else {
    out.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
    if (out.length > c.limit) {
      const rest = out.slice(c.limit - 1)
      out = out.slice(0, c.limit - 1)
      // Fold the long tail into one "Other" row so colors never have to repeat
      const sum = rest.reduce((t, r) => t + (avg ? 0 : r.value || 0), 0)
      const n = rest.reduce((t, r) => t + r.n, 0)
      other = { key: '__other', label: `Other (${rest.length})`, value: avg ? null : sum, n }
      if (!avg) out.push(other)
    }
  }
  return { total: val(all), count: rows.length, rows: out, kind: kindOf(c), avg, other }
}

/**
 * Colors for each group. Colors follow the group, not its rank: saved picks first, then each new
 * group takes the next series color nobody is using. The builder saves these on Save, so a
 * group keeps its color when the numbers (and the order) change.
 */
export function colorsFor(c, rows) {
  const out = {}, used = new Set()
  rows.forEach(r => { if (c.colors?.[r.key]) { out[r.key] = c.colors[r.key]; used.add(c.colors[r.key]) } })
  let next = 0
  rows.forEach(r => {
    if (out[r.key]) return
    if (r.key === '__other') { out[r.key] = C.slate; return }
    while (next < SERIES.length && used.has(SERIES[next])) next++
    out[r.key] = next < SERIES.length ? SERIES[next++] : C.slate
  })
  return out
}

/** "Month to date" etc. for a widget's subtitle */
export const rangeText = (c, period) => (c.range === 'dashboard' ? PERIODS[period] || 'All time' : RANGES[c.range])
