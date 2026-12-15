import { useEffect, useState, useRef } from 'react'
import { savePdf } from '../nativeDownload'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { useTags } from '../components/tags/tags'
import { isRegionScoped } from '../lib/regions'

// ── Multi-select searchable combobox ──────────────────────────────────────────
function MultiSelect({ options, selected, onChange, placeholder = 'Search…' }) {
  const [query, setQuery] = useState('')
  const [open, setOpen]   = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selectedIds = new Set(selected.map(s => s.value))
  const filtered    = options.filter(o =>
    !selectedIds.has(o.value) &&
    (o.label || '').toLowerCase().includes(query.toLowerCase())
  ).slice(0, 50)

  const add    = (opt) => { onChange([...selected, opt]); setQuery(''); setOpen(false) }
  const remove = (val) => onChange(selected.filter(s => s.value !== val))
  const clear  = () => { onChange([]); setQuery(''); setOpen(false) }

  return (
    <div ref={ref} className="relative min-w-[200px]">
      <div
        className="flex flex-wrap items-center gap-1.5 bg-fp-inset border border-fp-border rounded-lg px-2 py-1.5 focus-within:border-[#C8622A] cursor-text"
        onClick={() => setOpen(true)}
      >
        {selected.map(s => (
          <span key={s.value} className="flex items-center gap-1 bg-[#C8622A]/20 text-[#C8622A] text-xs px-2 py-0.5 rounded-full font-medium">
            {s.label}
            <button onClick={(e) => { e.stopPropagation(); remove(s.value) }} className="hover:text-fp-text leading-none">×</button>
          </span>
        ))}
        <input
          className="bg-transparent text-fp-text text-sm outline-none flex-1 min-w-[120px] py-0.5"
          placeholder={selected.length === 0 ? placeholder : 'Add more…'}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
        />
        {selected.length > 0 && (
          <button onClick={(e) => { e.stopPropagation(); clear() }} className="text-fp-muted hover:text-fp-text text-xs shrink-0 ml-1">✕ Clear</button>
        )}
      </div>
      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-fp-card border border-fp-border rounded-lg shadow-xl max-h-56 overflow-y-auto">
          {filtered.length === 0
            ? <p className="text-fp-muted text-sm px-3 py-2">{query ? 'No results' : 'All selected or no options'}</p>
            : filtered.map(opt => (
              <button key={opt.value} onClick={() => add(opt)}
                className="w-full text-left px-3 py-2 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                {opt.label}
              </button>
            ))
          }
        </div>
      )}
    </div>
  )
}

// Single-select searchable combobox
function SearchSelect({ options, value, onChange, placeholder = 'Search…' }) {
  const [query, setQuery]     = useState('')
  const [open, setOpen]       = useState(false)
  const [display, setDisplay] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    if (!value) { setDisplay(''); setQuery('') }
    else {
      const match = options.find(o => o.value === value)
      if (match) setDisplay(match.label)
    }
  }, [value, options])
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const filtered = options.filter(o => (o.label || '').toLowerCase().includes(query.toLowerCase())).slice(0, 50)
  const select = (opt) => { setDisplay(opt.label); setQuery(''); setOpen(false); onChange(opt) }
  const clear  = () => { setDisplay(''); setQuery(''); onChange(null) }

  return (
    <div ref={ref} className="relative min-w-[180px]">
      <div className="flex items-center bg-fp-inset border border-fp-border rounded-lg px-3 py-2 gap-2 focus-within:border-[#C8622A]">
        {display && !open && <span className="text-fp-text text-sm truncate max-w-[140px]">{display}</span>}
        <input
          className="bg-transparent text-fp-text text-sm outline-none flex-1"
          placeholder={display ? '' : placeholder}
          value={open ? query : ''}
          onFocus={() => { setOpen(true); setQuery('') }}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
        />
        {display
          ? <button onClick={clear} className="text-fp-muted hover:text-fp-text text-xs shrink-0">✕</button>
          : <span className="text-fp-muted text-xs shrink-0">▾</span>
        }
      </div>
      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-fp-card border border-fp-border rounded-lg shadow-xl max-h-56 overflow-y-auto">
          {filtered.length === 0
            ? <p className="text-fp-muted text-sm px-3 py-2">No results</p>
            : filtered.map(opt => (
              <button key={opt.value} onClick={() => select(opt)}
                className="w-full text-left px-3 py-2 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                {opt.label}
              </button>
            ))
          }
        </div>
      )}
    </div>
  )
}

// ── Nav config ────────────────────────────────────────────────────────────────
const MANUFACTURER_HIDDEN = new Set(['open_jobs', 'closed_jobs', 'service_tickets', 'purchase_orders', 'vendor_spend', 'payroll'])

const ALL_NAV_GROUPS = [
  {
    label: 'Quotes',
    items: [
      { key: 'open_quotes', label: 'Open Quotes',  icon: '📋' },
      { key: 'won_quotes',  label: 'Won Quotes',   icon: '🏆' },
      { key: 'lost_quotes', label: 'Lost Quotes',  icon: '❌' },
      { key: 'tag_summary', label: 'Sales by Tag', icon: '🏷️' },
    ]
  },
  {
    label: 'Jobs',
    items: [
      { key: 'open_jobs',      label: 'Open Jobs',      icon: '🔨' },
      { key: 'closed_jobs',    label: 'Closed Jobs',    icon: '✅' },
      { key: 'pm_performance', label: 'PM Performance', icon: '📊' },
    ]
  },
  {
    label: 'Operations',
    items: [
      { key: 'service_tickets', label: 'Service Tickets', icon: '🎫' },
      { key: 'invoices',        label: 'Invoices',        icon: '🧾' },
      { key: 'purchase_orders', label: 'Purchase Orders', icon: '📄' },
      { key: 'payroll',         label: 'Payroll',         icon: '💰' },
    ]
  },
  {
    label: 'Other',
    items: [
      { key: 'client_report', label: 'Client Report',  icon: '🏢' },
      { key: 'vendor_spend',  label: 'Vendor Summary', icon: '🏭' },
      { key: 'user_activity', label: 'User Activity',  icon: '👥' },
    ]
  },
]

const getNavGroups = (orgType) => {
  if (orgType !== 'manufacturer') return ALL_NAV_GROUPS
  return ALL_NAV_GROUPS
    .map(g => ({ ...g, items: g.items.filter(i => !MANUFACTURER_HIDDEN.has(i.key)) }))
    .filter(g => g.items.length > 0)
}

const ALL_REPORTS = ALL_NAV_GROUPS.flatMap(g => g.items)
const NO_DATE_FILTER  = ['user_activity', 'client_report', 'open_jobs']
const GRAY_DATE_FILTER = ['user_activity', 'client_report']

const REPORT_FILTERS = {
  open_quotes:      ['clients', 'rep', 'industry', 'tag'],
  won_quotes:       ['clients', 'rep', 'industry', 'tag'],
  lost_quotes:      ['clients', 'rep', 'industry', 'tag'],
  tag_summary:      ['rep', 'industry'],
  open_jobs:        ['clients'],
  closed_jobs:      ['clients'],
  service_tickets:  ['clients', 'tech', 'status', 'priority'],
  invoices:         ['status'],
  purchase_orders:  ['vendor', 'status'],
  client_report:    [],
  vendor_spend:     ['status'],
  user_activity:    [],
  payroll:          ['tech'],
  pm_performance:   [],
}

function today()    { return new Date().toISOString().slice(0, 10) }
function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }
const fmt$ = (n) => n != null ? `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : '—'

const BLANK_FILTERS = { clients: [], rep: '', industry: '', tech: '', status: '', priority: '', vendorName: '', tag: '' }

export default function Reports(props) {
  const { profile } = useProfile()
  const navigate    = useNavigate()
  const { can, canWrite } = usePermissions()
  const canExport = canWrite('reports')

  const orgType   = profile?.organizations?.org_type || 'integrator'
  const navGroups = getNavGroups(orgType)
  const tagApi    = useTags(['client', 'proposal'])
  // A deal's tags = its own + its client's
  const dealTagIds = (p) => [...new Set([...(tagApi.links.proposal[p.id] || []), ...(p.client_id ? (tagApi.links.client[p.client_id] || []) : [])])]
  const tagNames   = (ids) => ids.map(id => tagApi.tagById[id]?.name).filter(Boolean).sort().join(', ')

  const [activeReport, setActiveReport] = useState('open_quotes')
  const [dateFrom, setDateFrom]         = useState(daysAgo(90))
  const [dateTo, setDateTo]             = useState(today())
  const [filters, setFilters]           = useState(BLANK_FILTERS)
  const [loading, setLoading]           = useState(false)
  const [data, setData]                 = useState([])
  const [branded, setBranded]           = useState(false)

  const [selectedClient, setSelectedClient] = useState(null)
  const [clientReport, setClientReport]     = useState(null)
  const [clientLoading, setClientLoading]   = useState(false)

  const [vendorLineItems, setVendorLineItems] = useState({}) // vendor → grouped items
  const [vendorTotals, setVendorTotals] = useState(null)
  // Vendor Summary grouping: 'manufacturer' (who makes it) or 'vendor' (who we buy it from, e.g. ADI)
  const [vendorGroup, setVendorGroup] = useState(() => { try { return localStorage.getItem('reports_vendor_group') || 'manufacturer' } catch { return 'manufacturer' } })
  const vendorKey = vendorGroup === 'vendor' ? 'Vendor' : 'Manufacturer'
  const otherKey  = vendorGroup === 'vendor' ? 'Manufacturer' : 'Bought From'
  const [expandedVendor, setExpandedVendor]   = useState(null)
  const [vendorSearch, setVendorSearch]       = useState('')

  const [payrollLogs, setPayrollLogs]             = useState({})
  const [expandedPayrollTech, setExpandedPayrollTech] = useState(null)
  const [pmReport, setPmReport]                   = useState([]) // [{pm, jobs:[...], ...}]
  const [expandedPM, setExpandedPM]               = useState(null)

  const [clients,    setClients]    = useState([])
  const [reps,       setReps]       = useState([])
  const [industries, setIndustries] = useState([])
  const [techs,      setTechs]      = useState([])
  const [vendors,    setVendors]    = useState([])
  // null = no region filter; string[] = restrict to these rep names
  const [regionRepNames, setRegionRepNames] = useState(null)

  useEffect(() => {
    if (profile && !can('reports')) { navigate('/'); return }
  }, [profile])

  // If orgType loads and the active report is now hidden, reset to first available
  useEffect(() => {
    if (orgType === 'manufacturer' && MANUFACTURER_HIDDEN.has(activeReport)) {
      setActiveReport('open_quotes')
    }
  }, [orgType])

  useEffect(() => {
    if (!profile?.org_id) return
    const load = async () => {
      const isRegionalVP = props.featureRegions && isRegionScoped(profile)

      // If this is a regional VP, scope everything to their region's members
      let scopedRepNames = null
      if (isRegionalVP) {
        const { data: regionMembers } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('org_id', profile.org_id)
          .eq('region_id', profile.region_id)
        scopedRepNames = (regionMembers || []).map(m => m.full_name).filter(Boolean)
        setRegionRepNames(scopedRepNames)
      }

      const [clientsRes, propsRes, techsRes, vendorsRes] = await Promise.all([
        supabase.from('clients').select('id, company').eq('org_id', profile.org_id).order('company'),
        supabase.from('proposals').select('rep_name, industry').eq('org_id', profile.org_id),
        supabase.from('profiles').select('id, full_name, org_role, role').eq('org_id', profile.org_id).order('full_name'),
        supabase.from('vendors').select('id, vendor_name').eq('org_id', profile.org_id).eq('active', true).order('vendor_name'),
      ])
      setClients((clientsRes.data || []).map(c => ({ value: c.id, label: c.company })))

      const allRepNames = [...new Set((propsRes.data || []).map(r => r.rep_name).filter(Boolean))].sort()
      // If regional VP, only show reps in their region in the dropdown
      setReps(scopedRepNames !== null ? allRepNames.filter(r => scopedRepNames.includes(r)) : allRepNames)

      setIndustries([...new Set((propsRes.data || []).map(r => r.industry).filter(Boolean))].sort())
      setTechs((techsRes.data || [])
        .filter(t => ['technician', 'tech'].includes(t.org_role || t.role))
        .map(t => ({ value: t.id, label: t.full_name })))
      setVendors((vendorsRes.data || []).map(v => ({ value: v.id, label: v.vendor_name })))
    }
    load()
  }, [profile?.org_id])

  useEffect(() => {
    if (profile?.org_id && activeReport !== 'client_report') fetchReport()
  }, [profile?.org_id, activeReport, dateFrom, dateTo, filters, tagApi.ready, vendorGroup])

  const switchReport = (key) => {
    setActiveReport(key)
    setFilters(BLANK_FILTERS)
    setVendorSearch('')
    setData([])
    setExpandedPayrollTech(null)
    setPayrollLogs({})
    if (key !== 'client_report') setClientReport(null)
  }

  const setFilter = (key, val) => setFilters(prev => ({ ...prev, [key]: val }))

  const fetchReport = async () => {
    if (!profile?.org_id) return
    setLoading(true)
    setData([])

    const noDate = NO_DATE_FILTER.includes(activeReport)
    const from   = noDate ? null : dateFrom
    const to     = noDate ? null : dateTo

    const selectedClientIds   = filters.clients.map(c => c.value)
    const selectedClientNames = filters.clients.map(c => c.label)

    // ── Quotes ────────────────────────────────────────────────────────────────
    if (['open_quotes', 'won_quotes', 'lost_quotes'].includes(activeReport)) {
      const statusMap = { open_quotes: ['Draft', 'Sent'], won_quotes: ['Won'], lost_quotes: ['Lost'] }
      let q = supabase
        .from('proposals')
        .select('id, client_id, proposal_name, quote_number, status, client_name, company, industry, proposal_value, total_gross_margin_percent, msrp_total, close_date, created_at, rep_name')
        .eq('org_id', profile.org_id)
        .in('status', statusMap[activeReport])
        .order('created_at', { ascending: false })
      if (from) q = q.gte('created_at', from)
      if (to)   q = q.lte('created_at', to + 'T23:59:59')
      if (filters.rep) {
        q = q.eq('rep_name', filters.rep)
      } else if (regionRepNames !== null && regionRepNames.length > 0) {
        // Regional VP — auto-scope to their region's reps
        q = q.in('rep_name', regionRepNames)
      }
      if (filters.industry) q = q.eq('industry', filters.industry)
      if (selectedClientNames.length > 0) {
        const orStr = selectedClientNames.flatMap(n => [`company.ilike.%${n}%`, `client_name.ilike.%${n}%`]).join(',')
        q = q.or(orStr)
      }
      const { data: rawRows, error } = await q
      if (error) console.error(error)
      const rows = filters.tag ? (rawRows || []).filter(r => dealTagIds(r).includes(filters.tag)) : (rawRows || [])
      setData(rows.map(r => ({
        'Quote #':    r.quote_number || '—',
        'Name':       r.proposal_name || '—',
        'Status':     r.status,
        'Client':     r.company || r.client_name || '—',
        'Industry':   r.industry || '—',
        'Rep':        r.rep_name || '—',
        // Manufacturers: net (dealer price) is the value; MSRP is the list value beside it — no margin
        ...(orgType === 'manufacturer' ? {
          'Net':      r.proposal_value ? fmt$(r.proposal_value) : '—',
          'MSRP':     Number(r.msrp_total) > 0 ? fmt$(r.msrp_total) : '—',
        } : {
          'Value':    r.proposal_value ? fmt$(r.proposal_value) : '—',
          'Margin':   r.total_gross_margin_percent ? `${Number(r.total_gross_margin_percent).toFixed(1)}%` : '—',
        }),
        'Close Date': r.close_date || '—',
        'Created':    r.created_at?.slice(0, 10) || '—',
        ...(tagApi.tags.length ? { 'Tags': tagNames(dealTagIds(r)) || '—' } : {}),
      })))
    }

    // ── Sales by Tag ──────────────────────────────────────────────────────────
    if (activeReport === 'tag_summary') {
      let q = supabase
        .from('proposals')
        .select('id, client_id, status, proposal_value, subtotal_value, rep_name, industry, created_at')
        .eq('org_id', profile.org_id)
        .eq('is_current_revision', true)
        .is('archived_at', null)
      if (from) q = q.gte('created_at', from)
      if (to)   q = q.lte('created_at', to + 'T23:59:59')
      if (filters.rep) q = q.eq('rep_name', filters.rep)
      else if (regionRepNames !== null && regionRepNames.length > 0) q = q.in('rep_name', regionRepNames)
      if (filters.industry) q = q.eq('industry', filters.industry)
      const { data: deals, error } = await q.limit(10000)
      if (error) console.error(error)
      const blank = () => ({ open: 0, openVal: 0, won: 0, wonVal: 0, lost: 0 })
      const byTag = {}
      const add = (key, d) => {
        const b = (byTag[key] ||= blank())
        const v = Number(d.subtotal_value ?? d.proposal_value) || 0
        if (d.status === 'Won') { b.won++; b.wonVal += v }
        else if (d.status === 'Lost') b.lost++
        else { b.open++; b.openVal += v }
      }
      for (const d of deals || []) {
        const ids = dealTagIds(d)
        if (!ids.length) add('__untagged', d)
        for (const id of ids) add(id, d)
      }
      const row = (label, b) => ({
        'Tag':          label,
        'Open Deals':   b.open,
        'Open Value':   fmt$(b.openVal),
        'Won Deals':    b.won,
        'Won Value':    fmt$(b.wonVal),
        'Lost Deals':   b.lost,
        'Win Rate':     b.won + b.lost ? `${Math.round(100 * b.won / (b.won + b.lost))}%` : '—',
        'Avg Won Deal': b.won ? fmt$(b.wonVal / b.won) : '—',
        _sort: b.wonVal + b.openVal,
      })
      const rows = Object.entries(byTag)
        .filter(([k]) => k !== '__untagged')
        .map(([id, b]) => row(tagApi.tagById[id]?.name || 'Deleted tag', b))
        .sort((a, b) => b._sort - a._sort)
      if (byTag.__untagged) rows.push(row('(No tags)', byTag.__untagged))
      setData(rows.map(({ _sort, ...r }) => r))
    }

    // ── Jobs ──────────────────────────────────────────────────────────────────
    if (['open_jobs', 'closed_jobs'].includes(activeReport)) {
      const statusMap = { open_jobs: ['Pending', 'Scheduled', 'In Progress', 'Waiting on Parts', 'Punch List', 'On Hold'], closed_jobs: ['Completed', 'Cancelled'] }
      let q = supabase
        .from('jobs')
        .select('name, job_number, status, created_at, clients(company)')
        .eq('org_id', profile.org_id)
        .in('status', statusMap[activeReport])
        .order('created_at', { ascending: false })
      if (from) q = q.gte('created_at', from)
      if (to)   q = q.lte('created_at', to + 'T23:59:59')
      if (selectedClientIds.length === 1) q = q.eq('client_id', selectedClientIds[0])
      if (selectedClientIds.length > 1)  q = q.in('client_id', selectedClientIds)
      const { data: rows, error } = await q
      if (error) console.error('jobs error:', error)
      setData((rows || []).map(r => ({
        'Job #':    r.job_number || '—',
        'Job Name': r.name || '—',
        'Status':   r.status,
        'Client':   r.clients?.company || '—',
        'Created':  r.created_at?.slice(0, 10) || '—',
      })))
    }

    // ── Service Tickets ───────────────────────────────────────────────────────
    if (activeReport === 'service_tickets') {
      let q = supabase
        .from('service_tickets')
        .select('ticket_number, title, status, priority, created_at, clients(company), profiles!service_tickets_assigned_tech_id_fkey(full_name)')
        .eq('org_id', profile.org_id)
        .order('created_at', { ascending: false })
      if (from)             q = q.gte('created_at', from)
      if (to)               q = q.lte('created_at', to + 'T23:59:59')
      if (filters.tech)     q = q.eq('assigned_tech_id', filters.tech)
      if (filters.status)   q = q.eq('status', filters.status)
      if (filters.priority) q = q.eq('priority', filters.priority)
      if (selectedClientIds.length === 1) q = q.eq('client_id', selectedClientIds[0])
      if (selectedClientIds.length > 1)  q = q.in('client_id', selectedClientIds)
      const { data: rows, error } = await q
      if (error) console.error(error)
      setData((rows || []).map(r => ({
        'Ticket #': r.ticket_number || '—',
        'Title':    r.title || '—',
        'Status':   r.status,
        'Priority': r.priority || '—',
        'Client':   r.clients?.company || '—',
        'Tech':     r.profiles?.full_name || '—',
        'Created':  r.created_at?.slice(0, 10) || '—',
      })))
    }

    // ── Invoices ──────────────────────────────────────────────────────────────
    if (activeReport === 'invoices') {
      let q = supabase
        .from('invoices')
        .select('invoice_number, status, due_date, balance_due, created_at, proposals(proposal_name, company, client_name)')
        .eq('org_id', profile.org_id)
        .order('created_at', { ascending: false })
      if (from)           q = q.gte('created_at', from)
      if (to)             q = q.lte('created_at', to + 'T23:59:59')
      if (filters.status) q = q.eq('status', filters.status)
      const { data: rows, error } = await q
      if (error) console.error(error)
      const now = new Date()
      setData((rows || []).map(r => {
        const overdue = r.status === 'Sent' && r.due_date && new Date(r.due_date) < now
        return {
          'Invoice #': r.invoice_number || '—',
          'Client':    r.proposals?.company || r.proposals?.client_name || '—',
          'Proposal':  r.proposals?.proposal_name || '—',
          'Status':    overdue ? 'Overdue' : (r.status || '—'),
          'Balance':   r.balance_due != null ? fmt$(r.balance_due) : '—',
          'Due Date':  r.due_date || '—',
          'Created':   r.created_at?.slice(0, 10) || '—',
        }
      }))
    }

    // ── Purchase Orders ───────────────────────────────────────────────────────
    if (activeReport === 'purchase_orders') {
      let q = supabase
        .from('purchase_orders')
        .select('po_number, vendor_name, status, total_amount, created_at, proposals(proposal_name, company)')
        .eq('org_id', profile.org_id)
        .order('created_at', { ascending: false })
      if (from)               q = q.gte('created_at', from)
      if (to)                 q = q.lte('created_at', to + 'T23:59:59')
      if (filters.status)     q = q.eq('status', filters.status)
      if (filters.vendorName) q = q.ilike('vendor_name', `%${filters.vendorName}%`)
      const { data: rows, error } = await q
      if (error) console.error(error)
      setData((rows || []).map(r => ({
        'PO #':     r.po_number || '—',
        'Vendor':   r.vendor_name || '—',
        'Proposal': r.proposals?.company || r.proposals?.proposal_name || '—',
        'Status':   r.status || '—',
        'Total':    r.total_amount != null ? fmt$(r.total_amount) : '—',
        'Created':  r.created_at?.slice(0, 10) || '—',
      })))
    }

    // ── Vendor Summary ────────────────────────────────────────────────────────
    if (activeReport === 'vendor_spend') {
      setExpandedVendor(null)
      // Current revisions only (no double counting of old revisions), not archived; paged past 1000 rows
      const proposals = []
      for (let f = 0; ; f += 1000) {
        let pq = supabase.from('proposals').select('id, status').eq('org_id', profile.org_id)
          .eq('is_current_revision', true).is('archived_at', null)
        if (from) pq = pq.gte('created_at', from)
        if (to)   pq = pq.lte('created_at', to + 'T23:59:59')
        if (filters.status) pq = pq.eq('status', filters.status)
        const { data: page } = await pq.range(f, f + 999)
        proposals.push(...(page || []))
        if (!page || page.length < 1000) break
      }
      const statusOf = new Map(proposals.map(p => [p.id, p.status]))
      const ids = proposals.map(p => p.id)
      if (ids.length === 0) { setData([]); setVendorLineItems({}); setVendorTotals(null); setLoading(false); return }
      const rows = []
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150)
        for (let f = 0; ; f += 1000) {
          const { data: page } = await supabase.from('bom_line_items')
            .select('proposal_id, manufacturer, vendor, item_name, part_number_sku, category, your_cost_unit, quantity, customer_price_total')
            .in('proposal_id', chunk).range(f, f + 999)
          rows.push(...(page || []))
          if (!page || page.length < 1000) break
        }
      }

      const blank = () => ({ items: 0, units: 0, cost: 0, revenue: 0, wonUnits: 0, wonCost: 0, wonRevenue: 0 })
      const byVendor = Object.create(null)
      const byVendorItems = Object.create(null)
      const totals = blank()
      for (const r of rows) {
        const byVendorSide = vendorGroup === 'vendor'
        const v = byVendorSide ? (r.vendor?.trim() || 'No vendor set') : (r.manufacturer?.trim() || 'Unknown')
        const other = byVendorSide ? (r.manufacturer?.trim() || '—') : (r.vendor?.trim() || '—')
        const won = statusOf.get(r.proposal_id) === 'Won'
        const qty = Number(r.quantity) || 0
        const cost = (Number(r.your_cost_unit) || 0) * qty
        const rev = Number(r.customer_price_total) || 0
        if (!byVendor[v]) { byVendor[v] = blank(); byVendorItems[v] = Object.create(null) }
        const key = `${r.part_number_sku || r.item_name || 'Unknown'}|${other}`
        if (!byVendorItems[v][key]) byVendorItems[v][key] = { name: r.item_name || '—', sku: r.part_number_sku || '—', other, category: r.category || '—', qty: 0, wonQty: 0, cost: 0, revenue: 0, wonRevenue: 0 }
        for (const t of [byVendor[v], totals]) {
          t.items++; t.units += qty; t.cost += cost; t.revenue += rev
          if (won) { t.wonUnits += qty; t.wonCost += cost; t.wonRevenue += rev }
        }
        const it = byVendorItems[v][key]
        it.qty += qty; it.cost += cost; it.revenue += rev
        if (won) { it.wonQty += qty; it.wonRevenue += rev }
      }

      setVendorTotals(totals)
      setVendorLineItems(
        Object.fromEntries(Object.entries(byVendorItems).map(([v, items]) => [
          v, Object.values(items).sort((a, b) => b.revenue - a.revenue)
        ]))
      )
      const pct = (a, b) => b > 0 ? `${Math.round(a / b * 100)}%` : '—'
      setData(Object.entries(byVendor).sort((a, b) => b[1].revenue - a[1].revenue).map(([vendor, v]) => ({
        [vendorKey]: vendor, 'Line Items': v.items, 'Units Quoted': v.units, 'Units Won': v.wonUnits,
        'Quoted Revenue': fmt$(v.revenue), 'Won Revenue': fmt$(v.wonRevenue), 'Won %': pct(v.wonRevenue, v.revenue),
        'Quoted Cost': fmt$(v.cost), 'Won Cost': fmt$(v.wonCost),
      })))
    }

    // ── Payroll ───────────────────────────────────────────────────────────────
    if (activeReport === 'payroll') {
      setExpandedPayrollTech(null)
      // Get all profile IDs in the org so we can find logs even if org_id wasn't set
      const { data: orgProfs } = await supabase
        .from('profiles').select('id').eq('org_id', profile.org_id)
      const orgProfileIds = (orgProfs || []).map(p => p.id)

      let q = supabase
        .from('tech_daily_logs')
        .select('log_date, hours_worked, work_summary, user_id, profiles(full_name), jobs(name, job_number, clients(company))')
        .order('log_date', { ascending: false })
      if (from) q = q.gte('log_date', from)
      if (to)   q = q.lte('log_date', to)
      if (filters.tech) {
        q = q.eq('user_id', filters.tech)
      } else if (orgProfileIds.length) {
        q = q.in('user_id', orgProfileIds)
      }
      const { data: rows, error: prErr } = await q
      if (prErr) console.error('payroll error:', prErr)

      const byTech = Object.create(null)
      const byTechLogs = Object.create(null)
      for (const r of (rows || [])) {
        const name = r.profiles?.full_name || 'Unknown'
        if (!byTech[name]) byTech[name] = { hours: 0, days: new Set(), entries: 0 }
        byTech[name].hours += parseFloat(r.hours_worked) || 0
        byTech[name].days.add(r.log_date)
        byTech[name].entries++
        if (!byTechLogs[name]) byTechLogs[name] = []
        byTechLogs[name].push({
          date: r.log_date,
          job: r.jobs?.job_number || '—',
          jobName: r.jobs?.name || '—',
          client: r.jobs?.clients?.company || '—',
          hours: parseFloat(r.hours_worked) || 0,
          summary: r.work_summary || '',
        })
      }
      setPayrollLogs(byTechLogs)
      setData(Object.entries(byTech).sort((a, b) => a[0].localeCompare(b[0])).map(([tech, v]) => ({
        'Tech':        tech,
        'Total Hours': v.hours.toFixed(1),
        'Days Logged': v.days.size,
        'Entries':     v.entries,
      })))
    }

    // ── PM Performance ───────────────────────────────────────────────────────
    if (activeReport === 'pm_performance') {
      setExpandedPM(null)

      let jobsQ = supabase.from('jobs')
        .select('id, name, job_number, status, created_at, assigned_pm, proposal_id, clients(company), profiles!jobs_assigned_pm_fkey(full_name), proposals(proposal_value, total_your_cost, total_gross_margin_percent)')
        .eq('org_id', profile.org_id)
        .order('created_at', { ascending: false })
      if (from) jobsQ = jobsQ.gte('created_at', from)
      if (to)   jobsQ = jobsQ.lte('created_at', to + 'T23:59:59')
      const { data: jobs, error: jobsErr } = await jobsQ
      if (jobsErr) console.error('pm_performance jobs error:', jobsErr)

      const jobIds      = (jobs || []).map(j => j.id)
      const proposalIds = (jobs || []).map(j => j.proposal_id).filter(Boolean)

      const [{ data: logs }, { data: cos }, { data: pos }, { data: invs }] = jobIds.length
        ? await Promise.all([
            supabase.from('tech_daily_logs').select('job_id, hours_worked').in('job_id', jobIds),
            supabase.from('change_orders').select('job_id, status, amount').in('job_id', jobIds),
            supabase.from('purchase_orders').select('job_id, total_amount').in('job_id', jobIds),
            proposalIds.length
              ? supabase.from('invoices').select('proposal_id, total, status').in('proposal_id', proposalIds)
              : Promise.resolve({ data: [] }),
          ])
        : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }]

      const byPM = Object.create(null)
      for (const job of (jobs || [])) {
        const pmName = job.profiles?.full_name || 'Unassigned'
        if (!byPM[pmName]) byPM[pmName] = { pmName, pmId: job.assigned_pm, jobs: [] }

        const jobLogs     = (logs || []).filter(l => l.job_id === job.id)
        const jobCOs      = (cos  || []).filter(c => c.job_id === job.id)
        const jobPOs      = (pos  || []).filter(p => p.job_id === job.id)
        const jobInvs     = (invs || []).filter(v => v.proposal_id === job.proposal_id)

        const totalHours    = jobLogs.reduce((s, l) => s + (parseFloat(l.hours_worked) || 0), 0)
        const approvedCOs   = jobCOs.filter(c => c.status === 'Approved')
        const totalCOValue  = approvedCOs.reduce((s, c) => s + (parseFloat(c.amount) || 0), 0)
        const totalPOSpend  = jobPOs.reduce((s, p) => s + (parseFloat(p.total_amount) || 0), 0)
        const totalBilled   = jobInvs.reduce((s, v) => s + (parseFloat(v.total) || 0), 0)
        const isActive      = !['Completed', 'Cancelled'].includes(job.status)

        const contractValue = parseFloat(job.proposals?.proposal_value) || 0
        const estCost       = parseFloat(job.proposals?.total_your_cost) || 0
        const estMarginPct  = parseFloat(job.proposals?.total_gross_margin_percent) || null
        const totalRevenue  = contractValue + totalCOValue
        // Actual margin uses PO spend as the measurable actual cost
        const actualMargin  = totalRevenue > 0 ? totalRevenue - totalPOSpend : null

        byPM[pmName].jobs.push({
          id: job.id, name: job.name, jobNumber: job.job_number,
          status: job.status, client: job.clients?.company || '—',
          isActive, totalHours, totalPOSpend, totalBilled,
          coCount: approvedCOs.length, totalCOValue,
          contractValue, estCost, estMarginPct, totalRevenue, actualMargin,
          overBudget: estCost > 0 && totalPOSpend > estCost,
        })
      }

      const pmRows = Object.values(byPM).sort((a, b) => a.pmName.localeCompare(b.pmName))
      setPmReport(pmRows)
      const sumJ = (pm, fn) => pm.jobs.reduce((s, j) => s + (fn(j) || 0), 0)
      setData(pmRows.map(pm => ({
        'PM':              pm.pmName,
        'Active':          pm.jobs.filter(j => j.isActive).length,
        'Completed':       pm.jobs.filter(j => j.status === 'Completed').length,
        'Contract Value':  fmt$(sumJ(pm, j => j.contractValue)),
        'CO Value':        fmt$(sumJ(pm, j => j.totalCOValue)),
        'PO Spend':        fmt$(sumJ(pm, j => j.totalPOSpend)),
        'Billed':          fmt$(sumJ(pm, j => j.totalBilled)),
        'Hours':           sumJ(pm, j => j.totalHours).toFixed(1),
        'Jobs w/ COs':     pm.jobs.filter(j => j.coCount > 0).length,
      })))
    }

    // ── User Activity ─────────────────────────────────────────────────────────
    if (activeReport === 'user_activity') {
      const { data: rows, error: actErr } = await supabase.rpc('get_org_user_activity')
      if (actErr) console.error('user_activity query error:', actErr)
      setData((rows || []).map(r => ({
        'Name':         r.full_name || '—',
        'Email':        r.email || '—',
        'Role':         r.org_role || '—',
        'Last Login':   r.last_login
          ? new Date(r.last_login).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
          : 'Never',
        'Device':       r.last_login_platform === 'ios' ? 'iPhone' : r.last_login_platform === 'android' ? 'Android' : r.last_login_platform === 'web' ? 'Web' : '—',
        'Member Since': r.created_at?.slice(0, 10) || '—',
      })))
    }

    setLoading(false)
  }

  // ── Client Report ───────────────────────────────────────────────────────────
  const fetchClientReport = async (client) => {
    if (!client || !profile?.org_id) return
    setSelectedClient(client)
    setClientLoading(true)
    setClientReport(null)

    const [proposalsRes, jobsRes, ticketsRes, invoicesRes] = await Promise.all([
      supabase.from('proposals')
        .select('status, proposal_value, total_gross_margin_percent, msrp_total, created_at')
        .eq('org_id', profile.org_id)
        .or(`company.ilike.%${client.label}%,client_name.ilike.%${client.label}%`),
      supabase.from('jobs')
        .select('name, job_number, status, created_at')
        .eq('org_id', profile.org_id).eq('client_id', client.value),
      supabase.from('service_tickets')
        .select('ticket_number, title, status, priority, created_at')
        .eq('org_id', profile.org_id).eq('client_id', client.value)
        .order('created_at', { ascending: false }),
      supabase.from('invoices')
        .select('status, balance_due, due_date')
        .eq('org_id', profile.org_id),
    ])

    const proposals = proposalsRes.data || []
    const jobs      = jobsRes.data || []
    const tickets   = ticketsRes.data || []
    const now       = new Date()
    const won  = proposals.filter(p => p.status === 'Won')
    const open = proposals.filter(p => ['Draft', 'Sent'].includes(p.status))
    const totalWonValue  = won.reduce((s, p) => s + (Number(p.proposal_value) || 0), 0)
    const totalOpenValue = open.reduce((s, p) => s + (Number(p.proposal_value) || 0), 0)
    const avgMargin = won.length ? (won.reduce((s, p) => s + (Number(p.total_gross_margin_percent) || 0), 0) / won.length) : 0
    const outstanding = (invoicesRes.data || []).filter(i => (i.status === 'Sent' || (i.status === 'Sent' && i.due_date && new Date(i.due_date) < now)))
    const totalOutstanding = outstanding.reduce((s, i) => s + (Number(i.balance_due) || 0), 0)

    setClientReport({
      summary: {
        wonDeals: won.length, totalWonValue,
        openQuotes: open.length, totalOpenValue,
        avgMargin,
        wonMsrp: won.reduce((s, p) => s + (Number(p.msrp_total) || 0), 0),
        openJobs:    jobs.filter(j => !['Completed','Cancelled'].includes(j.status)).length,
        closedJobs:  jobs.filter(j => ['Completed','Cancelled'].includes(j.status)).length,
        openTickets: tickets.filter(t => !['Resolved','Cancelled'].includes(t.status)).length,
        totalOutstanding,
      },
      proposals: proposals.map(p => ({
        'Status': p.status,
        ...(orgType === 'manufacturer'
          ? { 'Net': fmt$(p.proposal_value), 'MSRP': Number(p.msrp_total) > 0 ? fmt$(p.msrp_total) : '—' }
          : { 'Value': fmt$(p.proposal_value), 'Margin': p.total_gross_margin_percent ? `${Number(p.total_gross_margin_percent).toFixed(1)}%` : '—' }),
        'Created': p.created_at?.slice(0, 10) || '—',
      })),
      jobs: jobs.map(j => ({ 'Job #': j.job_number || '—', 'Job Name': j.name || '—', 'Status': j.status, 'Created': j.created_at?.slice(0, 10) || '—' })),
      tickets: tickets.map(t => ({ 'Ticket #': t.ticket_number || '—', 'Title': t.title || '—', 'Status': t.status, 'Priority': t.priority || '—', 'Created': t.created_at?.slice(0, 10) || '—' })),
    })
    setClientLoading(false)
  }

  const exportClientPDF = async () => {
    if (!clientReport || !selectedClient) return
    const doc    = new jsPDF()
    const pageW  = doc.internal.pageSize.getWidth()
    const hexToRgb = (hex) => { const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex); return r ? [parseInt(r[1],16),parseInt(r[2],16),parseInt(r[3],16)] : [200,98,42] }
    const accent = branded && profile?.primary_color ? hexToRgb(profile.primary_color) : [200, 98, 42]

    // Header band
    doc.setFillColor(...accent)
    doc.rect(0, 0, pageW, 28, 'F')

    if (branded && profile?.company_name) {
      if (profile.logo_url) {
        try {
          const res = await fetch(profile.logo_url)
          const blob = await res.blob()
          const b64 = await new Promise(resolve => { const rd = new FileReader(); rd.onload = () => resolve(rd.result); rd.readAsDataURL(blob) })
          doc.addImage(b64, 'PNG', 10, 4, 0, 20)
        } catch { doc.setFontSize(13); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255); doc.text(profile.company_name, 14, 18) }
      } else {
        doc.setFontSize(13); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255); doc.text(profile.company_name, 14, 18)
      }
    } else {
      doc.setFontSize(14); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255); doc.text('ForgePt.', 14, 18)
    }
    doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(255,255,255)
    doc.text(`Client Report — ${selectedClient.label}`, pageW - 14, 12, { align: 'right' })
    doc.text(`Generated ${new Date().toLocaleDateString()}`, pageW - 14, 22, { align: 'right' })

    // Summary cards
    let y = 38
    doc.setFontSize(11); doc.setFont('helvetica','bold'); doc.setTextColor(40,40,40)
    doc.text('Summary', 14, y); y += 6

    const cards = [
      ['Won Deals',      clientReport.summary.wonDeals,       fmt$(clientReport.summary.totalWonValue)],
      ['Open Quotes',    clientReport.summary.openQuotes,     fmt$(clientReport.summary.totalOpenValue) + ' pipeline'],
      orgType === 'manufacturer'
        ? ['Won at MSRP',  fmt$(clientReport.summary.wonMsrp), 'list value of won deals']
        : ['Avg Margin',     `${clientReport.summary.avgMargin.toFixed(1)}%`, 'on won deals'],
      ['Outstanding',    fmt$(clientReport.summary.totalOutstanding), 'unpaid invoices'],
      ['Open Jobs',      clientReport.summary.openJobs,       ''],
      ['Completed Jobs', clientReport.summary.closedJobs,     ''],
      ['Open Tickets',   clientReport.summary.openTickets,    ''],
    ]
    const colW = (pageW - 28) / 4
    cards.forEach(([label, val, sub], i) => {
      const cx = 14 + (i % 4) * colW
      const cy = y + Math.floor(i / 4) * 22
      doc.setFillColor(245, 247, 250); doc.rect(cx, cy, colW - 3, 18, 'F')
      doc.setFontSize(7); doc.setFont('helvetica','normal'); doc.setTextColor(120,120,120)
      doc.text(String(label).toUpperCase(), cx + 3, cy + 6)
      doc.setFontSize(11); doc.setFont('helvetica','bold'); doc.setTextColor(40,40,40)
      doc.text(String(val), cx + 3, cy + 13)
      if (sub) { doc.setFontSize(6); doc.setFont('helvetica','normal'); doc.setTextColor(150,150,150); doc.text(String(sub), cx + 3, cy + 17) }
    })
    y += Math.ceil(cards.length / 4) * 22 + 8

    const tableOpts = { headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8 }, bodyStyles: { fontSize: 8, textColor: 40 }, alternateRowStyles: { fillColor: [245,247,250] }, margin: { left: 14, right: 14 } }

    if (clientReport.proposals.length) {
      doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(40,40,40)
      doc.text(`Proposals (${clientReport.proposals.length})`, 14, y); y += 3
      const propCols = Object.keys(clientReport.proposals[0])
      autoTable(doc, { startY: y, head: [propCols], body: clientReport.proposals.map(r => propCols.map(c => r[c])), ...tableOpts })
      y = doc.lastAutoTable.finalY + 8
    }
    if (clientReport.jobs.length) {
      doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(40,40,40)
      doc.text(`Jobs (${clientReport.jobs.length})`, 14, y); y += 3
      const jobCols = Object.keys(clientReport.jobs[0])
      autoTable(doc, { startY: y, head: [jobCols], body: clientReport.jobs.map(r => jobCols.map(c => r[c])), ...tableOpts })
      y = doc.lastAutoTable.finalY + 8
    }
    if (clientReport.tickets.length) {
      doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(40,40,40)
      doc.text(`Service Tickets (${clientReport.tickets.length})`, 14, y); y += 3
      const tkCols = Object.keys(clientReport.tickets[0])
      autoTable(doc, { startY: y, head: [tkCols], body: clientReport.tickets.map(r => tkCols.map(c => r[c])), ...tableOpts })
    }

    const prefix = branded && profile?.company_name ? profile.company_name.replace(/[^a-z0-9]/gi, '_') : 'ForgePt'
    await savePdf(doc, `${prefix}_Client_Report_${selectedClient.label.replace(/[^a-z0-9]/gi,'_')}_${today()}.pdf`)
  }

  const reportLabel   = ALL_REPORTS.find(r => r.key === activeReport)?.label || ''
  const columns       = data.length > 0 ? Object.keys(data[0]) : []
  const noDate        = GRAY_DATE_FILTER.includes(activeReport)
  const activeFilters = REPORT_FILTERS[activeReport] || []

  const exportExcel = (pmFilter = null) => {
    const wb = XLSX.utils.book_new()
    const prefix = branded && profile?.company_name ? profile.company_name.replace(/[^a-z0-9]/gi, '_') : 'ForgePt'
    const pmSuffix = pmFilter ? `_${pmFilter.replace(/[^a-z0-9]/gi, '_')}` : ''
    const filename = `${prefix}_${reportLabel.replace(/ /g, '_')}${pmSuffix}_${today()}.xlsx`

    const brandHeader = branded && profile?.company_name ? [
      [profile.company_name],
      [reportLabel],
      [`Generated ${new Date().toLocaleDateString()}${noDate ? '' : `  ·  ${dateFrom || ''} – ${dateTo || ''}`}`],
      [],
    ] : []

    if (activeReport === 'payroll') {
      const ws1 = XLSX.utils.aoa_to_sheet([
        ...brandHeader,
        columns,
        ...data.map(row => columns.map(c => row[c]))
      ])
      XLSX.utils.book_append_sheet(wb, ws1, 'Summary')
      const detailCols = ['Tech', 'Date', 'Job #', 'Job Name', 'Client', 'Hours', 'Work Summary']
      const detailRows = []
      for (const [tech, logs] of Object.entries(payrollLogs)) {
        for (const log of logs) {
          detailRows.push([tech, log.date, log.job, log.jobName, log.client, log.hours, log.summary])
        }
      }
      const ws2 = XLSX.utils.aoa_to_sheet([detailCols, ...detailRows])
      XLSX.utils.book_append_sheet(wb, ws2, 'Detail')
      XLSX.writeFile(wb, filename)
      return
    }

    if (activeReport === 'pm_performance') {
      const pmData = pmFilter ? pmReport.filter(p => p.pmName === pmFilter) : pmReport
      const sumCols = ['PM', 'Active', 'Completed', 'Contract Value', 'CO Value', 'PO Spend', 'Billed', 'Hours', 'Jobs w/ COs']
      const sumRows = pmData.map(pm => {
        const s = (fn) => pm.jobs.reduce((acc, j) => acc + (fn(j) || 0), 0)
        return [pm.pmName, pm.jobs.filter(j => j.isActive).length, pm.jobs.filter(j => j.status === 'Completed').length,
          s(j => j.contractValue), s(j => j.totalCOValue), s(j => j.totalPOSpend), s(j => j.totalBilled),
          +s(j => j.totalHours).toFixed(1), pm.jobs.filter(j => j.coCount > 0).length]
      })
      const ws1 = XLSX.utils.aoa_to_sheet([...brandHeader, sumCols, ...sumRows])
      XLSX.utils.book_append_sheet(wb, ws1, 'Summary')
      const jobCols = ['PM', 'Job #', 'Job Name', 'Client', 'Status', 'Contract $', 'Est. Margin %', 'Est. Cost', 'PO Spend', 'Billed', 'Hours', 'CO Count', 'CO Value']
      const jobRows = []
      for (const pm of pmData) {
        for (const job of pm.jobs) {
          jobRows.push([pm.pmName, job.jobNumber || '—', job.name, job.client, job.status,
            job.contractValue || 0, job.estMarginPct != null ? +job.estMarginPct.toFixed(1) : '',
            job.estCost || 0, job.totalPOSpend || 0, job.totalBilled || 0,
            +job.totalHours.toFixed(1), job.coCount, job.totalCOValue || 0])
        }
      }
      const ws2 = XLSX.utils.aoa_to_sheet([jobCols, ...jobRows])
      XLSX.utils.book_append_sheet(wb, ws2, 'Jobs Detail')
      XLSX.writeFile(wb, filename)
      return
    }

    if (activeReport === 'vendor_spend') {
      const filtered = vendorSearch
        ? data.filter(r => String(r[vendorKey]).toLowerCase().includes(vendorSearch.toLowerCase()))
        : data
      const ws1 = XLSX.utils.aoa_to_sheet([
        ...brandHeader,
        columns,
        ...filtered.map(row => columns.map(c => row[c]))
      ])
      XLSX.utils.book_append_sheet(wb, ws1, 'Vendor Summary')

      const aoa = [[vendorKey, 'Item', 'SKU', otherKey, 'Category', 'Qty Quoted', 'Qty Won', 'Total Cost', 'Quoted Revenue', 'Won Revenue']]
      for (const row of filtered) {
        const items = vendorLineItems[row[vendorKey]] || []
        if (!items.length) continue
        aoa.push([row[vendorKey], '', '', '', '', '', '', '', '', ''])
        for (const item of items) {
          aoa.push(['', item.name, item.sku, item.other, item.category, item.qty, item.wonQty, item.cost, item.revenue, item.wonRevenue])
        }
        aoa.push([])
      }
      const ws2 = XLSX.utils.aoa_to_sheet(aoa.length > 1 ? aoa : [['No line items']])
      XLSX.utils.book_append_sheet(wb, ws2, 'Line Items')
    } else {
      const ws = XLSX.utils.aoa_to_sheet([
        ...brandHeader,
        columns,
        ...data.map(row => columns.map(c => row[c]))
      ])
      XLSX.utils.book_append_sheet(wb, ws, reportLabel)
    }
    XLSX.writeFile(wb, filename)
  }

  const exportPDF = async (pmFilter = null) => {
    const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' })
    const pageW = doc.internal.pageSize.getWidth()

    const hexToRgb = (hex) => {
      const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
      return r ? [parseInt(r[1], 16), parseInt(r[2], 16), parseInt(r[3], 16)] : [200, 98, 42]
    }

    let startY = 36
    if (branded && profile?.company_name) {
      const accent = hexToRgb(profile.primary_color || '#C8622A')

      // Header band
      doc.setFillColor(...accent)
      doc.rect(0, 0, pageW, 28, 'F')

      // Try to load logo
      if (profile.logo_url) {
        try {
          const res  = await fetch(profile.logo_url)
          const blob = await res.blob()
          const b64  = await new Promise(resolve => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.readAsDataURL(blob)
          })
          doc.addImage(b64, 'PNG', 10, 4, 0, 20) // auto-width from 20px height
        } catch {
          doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255)
          doc.text(profile.company_name, 14, 18)
        }
      } else {
        doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255)
        doc.text(profile.company_name, 14, 18)
      }

      doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(255, 255, 255)
      doc.text(reportLabel, pageW - 14, 12, { align: 'right' })
      doc.text(`Generated ${new Date().toLocaleDateString()}${noDate ? '' : `  ·  ${dateFrom || ''} – ${dateTo || ''}`}`, pageW - 14, 22, { align: 'right' })

      startY = 38
    } else {
      doc.setFontSize(16); doc.setTextColor(200, 98, 42); doc.text('ForgePt.', 14, 16)
      doc.setTextColor(40, 40, 40); doc.setFontSize(12); doc.text(reportLabel, 14, 24)
      doc.setFontSize(9); doc.setTextColor(120, 120, 120)
      doc.text(`Generated ${new Date().toLocaleDateString()}${noDate ? '' : `  ·  ${dateFrom || ''} – ${dateTo || ''}`}`, 14, 30)
    }

    const accent = branded && profile?.primary_color ? hexToRgb(profile.primary_color) : [26, 45, 69]

    if (activeReport === 'payroll') {
      autoTable(doc, {
        startY, head: [columns], body: data.map(row => columns.map(c => row[c])),
        headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: 14, right: 14 },
      })
      const detailCols = ['Tech', 'Date', 'Job #', 'Job Name', 'Client', 'Hours', 'Work Summary']
      const detailRows = []
      for (const [tech, logs] of Object.entries(payrollLogs)) {
        for (const log of logs) {
          detailRows.push([tech, log.date, log.job, log.jobName, log.client, String(log.hours), log.summary])
        }
      }
      if (detailRows.length) {
        const afterY = doc.lastAutoTable?.finalY ?? 60
        doc.setFontSize(11); doc.setTextColor(40, 40, 40)
        doc.text('Detail', 14, afterY + 10)
        autoTable(doc, {
          startY: afterY + 15, head: [detailCols], body: detailRows,
          headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 7 },
          bodyStyles: { fontSize: 7, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
          margin: { left: 14, right: 14 },
          columnStyles: { 6: { cellWidth: 60 } },
        })
      }
      const prefix = branded && profile?.company_name ? profile.company_name.replace(/[^a-z0-9]/gi, '_') : 'ForgePt'
      await savePdf(doc, `${prefix}_Payroll_${today()}.pdf`)
      return
    }

    if (activeReport === 'pm_performance') {
      const pmData = pmFilter ? pmReport.filter(p => p.pmName === pmFilter) : pmReport
      const sumCols = ['PM', 'Active', 'Completed', 'Contract $', 'CO Value', 'PO Spend', 'Billed', 'Hours', 'Jobs w/ COs']
      const sumRows = pmData.map(pm => {
        const s = (fn) => pm.jobs.reduce((acc, j) => acc + (fn(j) || 0), 0)
        return [pm.pmName, pm.jobs.filter(j => j.isActive).length, pm.jobs.filter(j => j.status === 'Completed').length,
          fmt$(s(j => j.contractValue)), fmt$(s(j => j.totalCOValue)), fmt$(s(j => j.totalPOSpend)),
          fmt$(s(j => j.totalBilled)), s(j => j.totalHours).toFixed(1), pm.jobs.filter(j => j.coCount > 0).length]
      })
      autoTable(doc, {
        startY, head: [sumCols], body: sumRows,
        headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: 14, right: 14 },
      })
      const jobCols = ['PM', 'Job #', 'Job Name', 'Client', 'Status', 'Contract $', 'Est. Mgn%', 'PO Spend', 'Billed', 'Hrs', 'COs']
      const jobRows = []
      for (const pm of pmData) {
        for (const job of pm.jobs) {
          jobRows.push([pm.pmName, job.jobNumber || '—', job.name, job.client, job.status,
            job.contractValue > 0 ? fmt$(job.contractValue) : '—',
            job.estMarginPct != null ? job.estMarginPct.toFixed(1) + '%' : '—',
            job.totalPOSpend > 0 ? fmt$(job.totalPOSpend) : '—',
            job.totalBilled > 0 ? fmt$(job.totalBilled) : '—',
            job.totalHours.toFixed(1), job.coCount || 0])
        }
      }
      if (jobRows.length) {
        const afterY = doc.lastAutoTable?.finalY ?? 60
        doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(40, 40, 40)
        doc.text('Jobs Detail', 14, afterY + 10)
        autoTable(doc, {
          startY: afterY + 15, head: [jobCols], body: jobRows,
          headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 7 },
          bodyStyles: { fontSize: 7, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
          margin: { left: 14, right: 14 },
        })
      }
      const prefix = branded && profile?.company_name ? profile.company_name.replace(/[^a-z0-9]/gi, '_') : 'ForgePt'
      const nameSuffix = pmFilter ? `_${pmFilter.replace(/[^a-z0-9]/gi, '_')}` : ''
      await savePdf(doc, `${prefix}_PM_Performance${nameSuffix}_${today()}.pdf`)
      return
    }

    if (activeReport === 'vendor_spend') {
      const filtered = vendorSearch
        ? data.filter(r => String(r[vendorKey]).toLowerCase().includes(vendorSearch.toLowerCase()))
        : data
      autoTable(doc, {
        startY, head: [columns], body: filtered.map(row => columns.map(c => row[c])),
        headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: 14, right: 14 },
      })
      const itemCols = [vendorKey, 'Item', 'SKU', otherKey, 'Category', 'Qty Quoted', 'Qty Won', 'Total Cost', 'Quoted Rev', 'Won Rev']
      const itemRows = []
      for (const row of filtered) {
        for (const item of (vendorLineItems[row[vendorKey]] || [])) {
          itemRows.push([row[vendorKey], item.name, item.sku, item.other, item.category, item.qty, item.wonQty, fmt$(item.cost), fmt$(item.revenue), fmt$(item.wonRevenue)])
        }
      }
      if (itemRows.length) {
        const afterY = doc.lastAutoTable?.finalY ?? 60
        doc.setFontSize(11); doc.setTextColor(40, 40, 40)
        doc.text('Line Items Detail', 14, afterY + 10)
        autoTable(doc, {
          startY: afterY + 15, head: [itemCols], body: itemRows,
          headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 7 },
          bodyStyles: { fontSize: 7, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
          margin: { left: 14, right: 14 },
        })
      }
    } else {
      autoTable(doc, {
        startY, head: [columns], body: data.map(row => columns.map(c => row[c])),
        headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: 40 }, alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: 14, right: 14 },
      })
    }
    const prefix = branded && profile?.company_name ? profile.company_name.replace(/[^a-z0-9]/gi, '_') : 'ForgePt'
    await savePdf(doc, `${prefix}_${reportLabel.replace(/ /g, '_')}_${today()}.pdf`)
  }

  const selClass = "bg-fp-inset border border-fp-border text-fp-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-fp-brand"

  const MiniTable = ({ rows }) => {
    if (!rows?.length) return <p className="text-fp-muted text-sm py-3">None</p>
    const cols = Object.keys(rows[0])
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-fp-border">
            {cols.map(c => <th key={c} className="text-left px-3 py-2 text-fp-muted text-xs font-semibold uppercase tracking-wide whitespace-nowrap">{c}</th>)}
          </tr></thead>
          <tbody>{rows.map((row, i) => (
            <tr key={i} className="border-b border-[#0F1C2E]/60">
              {cols.map(c => <td key={c} className="px-3 py-2 text-fp-text whitespace-nowrap">{row[c]}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar {...props} />
      <div className="flex-1 p-4 lg:p-8 overflow-auto">
        <div className="max-w-6xl mx-auto">

          <div className="flex flex-wrap items-start justify-between gap-3 mb-8">
            <div>
              <h1 className="text-fp-text text-2xl font-bold">Reports</h1>
              <p className="text-fp-muted text-sm mt-1">Export data as Excel or PDF</p>
            </div>
            {activeReport !== 'client_report' && canExport && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={branded}
                    onChange={e => setBranded(e.target.checked)}
                    className="accent-fp-brand w-4 h-4"
                  />
                  <span className="text-fp-muted text-sm hover:text-fp-text transition-colors">Include branding</span>
                </label>
                <button onClick={() => exportExcel()} disabled={data.length === 0}
                  className="flex items-center gap-2 px-4 py-2 bg-[#1a7a4a] hover:bg-[#1a7a4a]/80 disabled:opacity-40 disabled:cursor-not-allowed text-fp-text text-sm font-medium rounded-lg transition-colors">
                  <span>📊</span> Export Excel
                </button>
                <button onClick={() => exportPDF()} disabled={data.length === 0}
                  className="flex items-center gap-2 px-4 py-2 bg-[#C8622A] hover:bg-[#C8622A]/80 disabled:opacity-40 disabled:cursor-not-allowed text-fp-text text-sm font-medium rounded-lg transition-colors">
                  <span>📄</span> Export PDF
                </button>
              </div>
            )}
          </div>

          {/* Mobile report selector */}
          <div className="lg:hidden mb-5">
            <select
              value={activeReport}
              onChange={e => switchReport(e.target.value)}
              className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-fp-brand"
            >
              {navGroups.map(group => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map(r => <option key={r.key} value={r.key}>{r.icon} {r.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="flex gap-6">
            {/* Left nav — desktop only */}
            <div className="hidden lg:block w-48 shrink-0 space-y-4">
              {navGroups.map(group => (
                <div key={group.label}>
                  <p className="text-fp-muted text-xs font-semibold uppercase tracking-wider px-3 mb-1">{group.label}</p>
                  <div className="space-y-0.5">
                    {group.items.map(r => (
                      <button key={r.key} onClick={() => switchReport(r.key)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-all ${
                          activeReport === r.key ? 'bg-[#C8622A]/20 text-[#C8622A]' : 'text-fp-muted hover:text-fp-text hover:bg-fp-card'
                        }`}>
                        <span>{r.icon}</span>{r.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex-1 min-w-0">

              {/* ── Client Report ── */}
              {activeReport === 'client_report' ? (
                <div>
                  <div className="bg-fp-card rounded-xl p-4 mb-4">
                    <label className="block text-fp-muted text-xs font-medium mb-2">Search Client</label>
                    <div className="max-w-xs">
                      <SearchSelect
                        options={clients}
                        value={selectedClient?.value}
                        onChange={(opt) => opt ? fetchClientReport(opt) : (setSelectedClient(null), setClientReport(null))}
                        placeholder="Type client name…"
                      />
                    </div>
                  </div>
                  {clientLoading && <div className="text-center text-fp-muted py-16 text-sm">Loading…</div>}
                  {!clientLoading && !clientReport && (
                    <div className="text-center text-fp-muted py-16 text-sm">Search for a client to see their report</div>
                  )}
                  {clientReport && (
                    <div className="space-y-4">
                      <div className="flex justify-end gap-3">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input type="checkbox" checked={branded} onChange={e => setBranded(e.target.checked)} className="accent-fp-brand w-4 h-4"/>
                          <span className="text-fp-muted text-sm hover:text-fp-text transition-colors">Include branding</span>
                        </label>
                        <button onClick={exportClientPDF}
                          className="flex items-center gap-2 px-4 py-2 bg-[#C8622A] hover:bg-[#C8622A]/80 text-fp-text text-sm font-medium rounded-lg transition-colors">
                          <span>📄</span> Export PDF
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {[
                          { label: 'Won Deals',      value: clientReport.summary.wonDeals,        sub: fmt$(clientReport.summary.totalWonValue) },
                          { label: 'Open Quotes',    value: clientReport.summary.openQuotes,      sub: fmt$(clientReport.summary.totalOpenValue) + ' pipeline' },
                          orgType === 'manufacturer'
                            ? { label: 'Won at MSRP', value: fmt$(clientReport.summary.wonMsrp), sub: 'list value of won deals' }
                            : { label: 'Avg Margin',     value: `${clientReport.summary.avgMargin.toFixed(1)}%`, sub: 'on won deals' },
                          { label: 'Outstanding',    value: fmt$(clientReport.summary.totalOutstanding), sub: 'unpaid invoices' },
                          { label: 'Open Jobs',      value: clientReport.summary.openJobs,        sub: '' },
                          { label: 'Completed Jobs', value: clientReport.summary.closedJobs,      sub: '' },
                          { label: 'Open Tickets',   value: clientReport.summary.openTickets,     sub: '' },
                        ].map(card => (
                          <div key={card.label} className="bg-fp-card rounded-xl p-4">
                            <p className="text-fp-muted text-xs font-medium mb-1">{card.label}</p>
                            <p className="text-fp-text text-xl font-bold">{card.value}</p>
                            {card.sub && <p className="text-fp-muted text-xs mt-0.5">{card.sub}</p>}
                          </div>
                        ))}
                      </div>
                      <div className="bg-fp-card rounded-xl p-4">
                        <p className="text-fp-text font-semibold mb-3">Proposals ({clientReport.proposals.length})</p>
                        <MiniTable rows={clientReport.proposals} />
                      </div>
                      <div className="bg-fp-card rounded-xl p-4">
                        <p className="text-fp-text font-semibold mb-3">Jobs ({clientReport.jobs.length})</p>
                        <MiniTable rows={clientReport.jobs} />
                      </div>
                      <div className="bg-fp-card rounded-xl p-4">
                        <p className="text-fp-text font-semibold mb-3">Service Tickets ({clientReport.tickets.length})</p>
                        <MiniTable rows={clientReport.tickets} />
                      </div>
                    </div>
                  )}
                </div>

              ) : (
                <>
                  {/* Filters */}
                  <div className="bg-fp-card rounded-xl p-4 mb-4 space-y-3">
                    {/* Date row */}
                    <div className={`flex flex-wrap items-end gap-3 ${noDate ? 'opacity-40 pointer-events-none select-none' : ''}`}>
                      <div>
                        <label className="block text-fp-muted text-xs font-medium mb-1">From</label>
                        <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className={selClass} />
                      </div>
                      <div>
                        <label className="block text-fp-muted text-xs font-medium mb-1">To</label>
                        <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className={selClass} />
                      </div>
                      <div className="flex gap-2 pb-0.5">
                        <button onClick={() => { setDateFrom(daysAgo(30)); setDateTo(today()) }} className="text-xs px-3 py-1.5 rounded-lg bg-fp-inset text-fp-muted hover:text-fp-text transition-colors">30d</button>
                        <button onClick={() => { setDateFrom(daysAgo(90)); setDateTo(today()) }} className="text-xs px-3 py-1.5 rounded-lg bg-fp-inset text-fp-muted hover:text-fp-text transition-colors">90d</button>
                        <button onClick={() => { setDateFrom(''); setDateTo('') }}               className="text-xs px-3 py-1.5 rounded-lg bg-fp-inset text-fp-muted hover:text-fp-text transition-colors">All</button>
                      </div>
                      <div className="ml-auto text-fp-muted text-sm self-end pb-0.5">
                        {!loading && <span>{data.length} row{data.length !== 1 ? 's' : ''}</span>}
                      </div>
                    </div>

                    {/* Contextual filters */}
                    {activeFilters.length > 0 && (
                      <div className="flex flex-wrap gap-3 pt-2 border-t border-fp-border">
                        {activeFilters.includes('clients') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Client</label>
                            <MultiSelect
                              options={clients}
                              selected={filters.clients}
                              onChange={(val) => setFilter('clients', val)}
                              placeholder="Search clients…"
                            />
                          </div>
                        )}
                        {activeFilters.includes('rep') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Rep</label>
                            <select value={filters.rep} onChange={e => setFilter('rep', e.target.value)} className={selClass}>
                              <option value="">All Reps</option>
                              {reps.map(r => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </div>
                        )}
                        {activeFilters.includes('industry') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Industry</label>
                            <select value={filters.industry} onChange={e => setFilter('industry', e.target.value)} className={selClass}>
                              <option value="">All Industries</option>
                              {industries.map(i => <option key={i} value={i}>{i}</option>)}
                            </select>
                          </div>
                        )}
                        {activeFilters.includes('tag') && tagApi.tags.length > 0 && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Tag</label>
                            <select value={filters.tag} onChange={e => setFilter('tag', e.target.value)} className={selClass}>
                              <option value="">All Tags</option>
                              {tagApi.tags.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                          </div>
                        )}
                        {activeFilters.includes('tech') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Technician</label>
                            <SearchSelect
                              options={techs}
                              value={filters.tech}
                              onChange={(opt) => setFilter('tech', opt?.value || '')}
                              placeholder="All techs…"
                            />
                          </div>
                        )}
                        {activeFilters.includes('status') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Status</label>
                            <select value={filters.status} onChange={e => setFilter('status', e.target.value)} className={selClass}>
                              <option value="">All Statuses</option>
                              {activeReport === 'service_tickets' && ['Open','In Progress','Resolved','Cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
                              {activeReport === 'invoices'        && ['Draft','Sent','Paid'].map(s => <option key={s} value={s}>{s}</option>)}
                              {activeReport === 'purchase_orders' && ['Draft','Sent','Partial','Received','Cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
                              {activeReport === 'vendor_spend'    && [['Won','Won'],['Sent','Open (sent)'],['Draft','Draft'],['Lost','Lost']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </select>
                          </div>
                        )}
                        {activeFilters.includes('priority') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Priority</label>
                            <select value={filters.priority} onChange={e => setFilter('priority', e.target.value)} className={selClass}>
                              <option value="">All Priorities</option>
                              {['Low','Normal','High','Urgent'].map(p => <option key={p} value={p}>{p}</option>)}
                            </select>
                          </div>
                        )}
                        {activeFilters.includes('vendor') && (
                          <div>
                            <label className="block text-fp-muted text-xs font-medium mb-1">Vendor</label>
                            <SearchSelect
                              options={vendors}
                              value={filters.vendorName}
                              onChange={(opt) => setFilter('vendorName', opt?.label || '')}
                              placeholder="All vendors…"
                            />
                          </div>
                        )}
                        {(filters.clients.length > 0 || filters.rep || filters.industry || filters.tech || filters.status || filters.priority || filters.vendorName || filters.tag) && (
                          <div className="self-end pb-0.5">
                            <button onClick={() => setFilters(BLANK_FILTERS)} className="text-xs px-3 py-1.5 rounded-lg bg-fp-inset text-fp-muted hover:text-fp-text transition-colors">Clear filters</button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Table */}
                  <div className="bg-fp-card rounded-xl overflow-hidden">
                    {loading ? (
                      <div className="text-center text-fp-muted py-16 text-sm">Loading…</div>
                    ) : data.length === 0 ? (
                      <div className="text-center text-fp-muted py-16 text-sm">No data for this report</div>
                    ) : activeReport === 'payroll' ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-fp-border">
                              <th className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide w-6" />
                              {columns.map(col => <th key={col} className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide whitespace-nowrap">{col}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {data.map((row, i) => {
                              const tech = row['Tech']
                              const isOpen = expandedPayrollTech === tech
                              const logs = payrollLogs[tech] || []
                              return (
                                <>
                                  <tr key={i} onClick={() => setExpandedPayrollTech(isOpen ? null : tech)}
                                    className="border-b border-[#0F1C2E]/60 hover:bg-fp-inset/40 transition-colors cursor-pointer">
                                    <td className="px-4 py-3 text-fp-muted text-xs">{isOpen ? '−' : '+'}</td>
                                    {columns.map(col => <td key={col} className="px-4 py-3 text-fp-text whitespace-nowrap font-medium">{row[col]}</td>)}
                                  </tr>
                                  {isOpen && (
                                    <tr key={`${i}-detail`} className="border-b border-[#0F1C2E]/60 bg-fp-inset/60">
                                      <td colSpan={columns.length + 1} className="px-6 py-3">
                                        <table className="w-full text-xs">
                                          <thead>
                                            <tr className="border-b border-fp-border">
                                              <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Date</th>
                                              <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Job #</th>
                                              <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Job Name</th>
                                              <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Client</th>
                                              <th className="text-right py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Hours</th>
                                              <th className="text-left py-2 text-fp-muted font-semibold uppercase tracking-wide">Work Summary</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {logs.map((log, j) => (
                                              <tr key={j} className="border-b border-fp-border/40">
                                                <td className="py-1.5 pr-4 text-fp-muted font-mono whitespace-nowrap">{log.date}</td>
                                                <td className="py-1.5 pr-4 text-fp-muted font-mono whitespace-nowrap">{log.job}</td>
                                                <td className="py-1.5 pr-4 text-fp-text whitespace-nowrap">{log.jobName}</td>
                                                <td className="py-1.5 pr-4 text-fp-text whitespace-nowrap">{log.client}</td>
                                                <td className="py-1.5 pr-4 text-[#C8622A] font-bold text-right whitespace-nowrap">{log.hours}</td>
                                                <td className="py-1.5 text-fp-muted max-w-xs">{log.summary}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </td>
                                    </tr>
                                  )}
                                </>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : activeReport === 'pm_performance' ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-fp-border">
                              <th className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide w-6" />
                              {columns.map(col => <th key={col} className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide whitespace-nowrap">{col}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {pmReport.map((pm, i) => {
                              const isOpen = expandedPM === pm.pmName
                              const row = data[i] || {}
                              return (
                                <>
                                  <tr key={i} onClick={() => setExpandedPM(isOpen ? null : pm.pmName)}
                                    className="border-b border-fp-border/60 hover:bg-fp-inset/40 transition-colors cursor-pointer">
                                    <td className="px-4 py-3 text-fp-muted text-xs">{isOpen ? '−' : '+'}</td>
                                    {columns.map(col => {
                                      const val = row[col]
                                      const isAlert = col === 'Jobs w/ COs' && parseInt(val) > 0
                                      const isRevenue = ['Contract Value', 'CO Value', 'Billed'].includes(col)
                                      return (
                                        <td key={col} className={`px-4 py-3 whitespace-nowrap font-medium tabular-nums ${isAlert ? 'text-yellow-400' : isRevenue ? 'text-green-400' : 'text-fp-text'}`}>{val}</td>
                                      )
                                    })}
                                    <td className="px-3 py-3 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                                      <div className="flex gap-1.5">
                                        <button onClick={() => exportExcel(pm.pmName)}
                                          className="text-xs px-2 py-1 rounded bg-fp-inset hover:bg-[#1E3A5F] text-fp-muted hover:text-fp-text transition-colors">XLS</button>
                                        <button onClick={() => exportPDF(pm.pmName)}
                                          className="text-xs px-2 py-1 rounded bg-fp-inset hover:bg-[#1E3A5F] text-fp-muted hover:text-fp-text transition-colors">PDF</button>
                                      </div>
                                    </td>
                                  </tr>
                                  {isOpen && (
                                    <tr key={`${i}-detail`} className="border-b border-fp-border/60 bg-fp-inset/30">
                                      <td colSpan={columns.length + 1} className="px-6 py-3">
                                        <table className="w-full text-xs">
                                          <thead>
                                            <tr className="border-b border-fp-border">
                                              <th className="text-left py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Job #</th>
                                              <th className="text-left py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Job Name</th>
                                              <th className="text-left py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Client</th>
                                              <th className="text-left py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Status</th>
                                              <th className="text-right py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Contract $</th>
                                              <th className="text-right py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Est. Margin</th>
                                              <th className="text-right py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">PO Spend</th>
                                              <th className="text-right py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Billed</th>
                                              <th className="text-right py-2 pr-3 text-fp-muted font-semibold uppercase tracking-wide">Hours</th>
                                              <th className="text-right py-2 text-fp-muted font-semibold uppercase tracking-wide">COs</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {pm.jobs.map((job, j) => (
                                              <tr key={j} onClick={() => navigate(`/job/${job.id}`)}
                                                className={`border-b border-fp-border/40 cursor-pointer hover:bg-fp-inset/60 transition-colors ${job.overBudget ? 'bg-red-500/5' : job.coCount > 0 ? 'bg-yellow-500/5' : ''}`}>
                                                <td className="py-1.5 pr-3 text-fp-muted font-mono whitespace-nowrap">{job.jobNumber || '—'}</td>
                                                <td className="py-1.5 pr-3 text-fp-text whitespace-nowrap max-w-[160px] truncate">{job.name}</td>
                                                <td className="py-1.5 pr-3 text-fp-muted whitespace-nowrap">{job.client}</td>
                                                <td className="py-1.5 pr-3 whitespace-nowrap">
                                                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${
                                                    job.status === 'Completed' ? 'bg-green-500/15 text-green-400' :
                                                    job.status === 'Cancelled' ? 'bg-fp-muted/20 text-fp-muted' :
                                                    job.status === 'On Hold' ? 'bg-yellow-500/15 text-yellow-400' :
                                                    'bg-blue-500/15 text-blue-400'
                                                  }`}>{job.status}</span>
                                                </td>
                                                <td className="py-1.5 pr-3 text-fp-text text-right tabular-nums whitespace-nowrap">{job.contractValue > 0 ? fmt$(job.contractValue) : '—'}</td>
                                                <td className={`py-1.5 pr-3 text-right tabular-nums whitespace-nowrap font-semibold ${job.estMarginPct != null ? (job.estMarginPct >= 30 ? 'text-green-400' : job.estMarginPct >= 15 ? 'text-yellow-400' : 'text-red-400') : 'text-fp-muted'}`}>
                                                  {job.estMarginPct != null ? `${job.estMarginPct.toFixed(1)}%` : '—'}
                                                </td>
                                                <td className={`py-1.5 pr-3 text-right tabular-nums whitespace-nowrap ${job.overBudget ? 'text-red-400 font-semibold' : 'text-fp-text'}`}>
                                                  {job.totalPOSpend > 0 ? fmt$(job.totalPOSpend) : '—'}
                                                  {job.overBudget && <span className="ml-1 text-red-400">↑</span>}
                                                </td>
                                                <td className="py-1.5 pr-3 text-fp-text text-right tabular-nums whitespace-nowrap">{job.totalBilled > 0 ? fmt$(job.totalBilled) : '—'}</td>
                                                <td className="py-1.5 pr-3 text-fp-text text-right tabular-nums">{job.totalHours.toFixed(1)}</td>
                                                <td className={`py-1.5 text-right tabular-nums font-semibold ${job.coCount > 0 ? 'text-yellow-400' : 'text-fp-muted'}`}>{job.coCount || '—'}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </td>
                                    </tr>
                                  )}
                                </>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : activeReport === 'vendor_spend' ? (
                      /* Vendor summary — expandable rows */
                      <div>
                        <div className="px-4 py-3 border-b border-fp-border flex flex-wrap items-center gap-x-6 gap-y-3">
                          {vendorTotals && (() => {
                            const pct = vendorTotals.revenue > 0 ? Math.min(100, vendorTotals.wonRevenue / vendorTotals.revenue * 100) : 0
                            const C = 2 * Math.PI * 14
                            return (
                              <div className="flex items-center gap-3">
                                <div className="relative w-12 h-12 shrink-0">
                                  <svg width="48" height="48" viewBox="0 0 36 36" aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
                                    <circle cx="18" cy="18" r="14" fill="none" stroke="var(--fp-inset)" strokeWidth="4" />
                                    {pct > 0 && <circle cx="18" cy="18" r="14" fill="none" stroke="#22C55E" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(C * pct / 100).toFixed(2)} ${C.toFixed(2)}`} />}
                                  </svg>
                                  <span className="absolute inset-0 grid place-items-center text-fp-text text-[11px] font-bold tabular-nums">{Math.round(pct)}%</span>
                                </div>
                                <div className="text-sm">
                                  <p className="text-fp-text font-semibold tabular-nums">{fmt$(vendorTotals.wonRevenue)} won <span className="text-fp-muted font-normal">of {fmt$(vendorTotals.revenue)} quoted</span></p>
                                  <p className="text-fp-muted text-xs tabular-nums">Cost {fmt$(vendorTotals.wonCost)} won of {fmt$(vendorTotals.cost)} quoted{filters.status ? ` · ${filters.status === 'Sent' ? 'Open' : filters.status} proposals only` : ''}</p>
                                </div>
                              </div>
                            )
                          })()}
                          <div className="flex items-center gap-2" role="group" aria-label="Group by">
                            <span className="text-fp-muted text-xs">Group by</span>
                            <div className="flex rounded-lg overflow-hidden border border-fp-border">
                              {[['manufacturer', 'Manufacturer'], ['vendor', 'Vendor (bought from)']].map(([k, l]) => (
                                <button key={k} onClick={() => { setVendorGroup(k); setExpandedVendor(null); try { localStorage.setItem('reports_vendor_group', k) } catch {} }}
                                  className={`px-3 py-1.5 text-xs font-semibold ${vendorGroup === k ? 'bg-fp-brand text-white' : 'text-fp-muted hover:text-fp-text'}`}>{l}</button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="text"
                            placeholder={vendorGroup === 'vendor' ? 'Search vendor…' : 'Search manufacturer…'}
                            value={vendorSearch}
                            onChange={e => setVendorSearch(e.target.value)}
                            className="bg-fp-inset border border-fp-border text-fp-text text-sm rounded-lg px-3 py-1.5 w-56 focus:outline-none focus:border-fp-brand"
                          />
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-fp-border">
                                <th className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide w-6" />
                                {columns.map(col => <th key={col} className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide whitespace-nowrap">{col}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {data
                                .filter(row => !vendorSearch || String(row[vendorKey]).toLowerCase().includes(vendorSearch.toLowerCase()))
                                .map((row, i) => {
                                const vendor = row[vendorKey]
                                const isOpen = expandedVendor === vendor
                                const items  = vendorLineItems[vendor] || []
                                return (
                                  <>
                                    <tr key={i}
                                      onClick={() => setExpandedVendor(isOpen ? null : vendor)}
                                      className="border-b border-[#0F1C2E]/60 hover:bg-fp-inset/40 transition-colors cursor-pointer">
                                      <td className="px-4 py-3 text-fp-muted text-xs">{isOpen ? '−' : '+'}</td>
                                      {columns.map(col => <td key={col} className="px-4 py-3 text-fp-text whitespace-nowrap">{row[col]}</td>)}
                                    </tr>
                                    {isOpen && (
                                      <tr key={`${i}-detail`} className="border-b border-[#0F1C2E]/60 bg-fp-inset/60">
                                        <td colSpan={columns.length + 1} className="px-6 py-3">
                                          {vendorGroup === 'vendor' && vendor !== 'No vendor set' && (
                                            <button onClick={() => navigate(`/vendor?name=${encodeURIComponent(vendor)}`)} className="text-fp-brand text-xs font-semibold mb-2 hover:opacity-80">Open {vendor} →</button>
                                          )}
                                          <table className="w-full text-xs">
                                            <thead>
                                              <tr className="border-b border-fp-border">
                                                <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Item</th>
                                                <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">SKU</th>
                                                <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">{otherKey}</th>
                                                <th className="text-left py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Category</th>
                                                <th className="text-right py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Qty Quoted</th>
                                                <th className="text-right py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Qty Won</th>
                                                <th className="text-right py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Total Cost</th>
                                                <th className="text-right py-2 pr-4 text-fp-muted font-semibold uppercase tracking-wide">Quoted Rev</th>
                                                <th className="text-right py-2 text-fp-muted font-semibold uppercase tracking-wide">Won Rev</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {items.map((item, j) => (
                                                <tr key={j} className="border-b border-fp-border/40">
                                                  <td className="py-1.5 pr-4 text-fp-text">{item.name}</td>
                                                  <td className="py-1.5 pr-4 text-fp-muted font-mono">{item.sku}</td>
                                                  <td className="py-1.5 pr-4 text-fp-text">{item.other}</td>
                                                  <td className="py-1.5 pr-4 text-fp-muted">{item.category}</td>
                                                  <td className="py-1.5 pr-4 text-fp-text text-right">{item.qty}</td>
                                                  <td className="py-1.5 pr-4 text-right text-green-500">{item.wonQty || '—'}</td>
                                                  <td className="py-1.5 pr-4 text-fp-text text-right">{fmt$(item.cost)}</td>
                                                  <td className="py-1.5 pr-4 text-fp-text text-right">{fmt$(item.revenue)}</td>
                                                  <td className="py-1.5 text-right text-green-500">{item.wonRevenue ? fmt$(item.wonRevenue) : '—'}</td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </td>
                                      </tr>
                                    )}
                                  </>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-fp-border">
                              {columns.map(col => <th key={col} className="text-left px-4 py-3 text-fp-muted text-xs font-semibold uppercase tracking-wide whitespace-nowrap">{col}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {data.map((row, i) => (
                              <tr key={i} className="border-b border-[#0F1C2E]/60 hover:bg-fp-inset/40 transition-colors">
                                {columns.map(col => <td key={col} className="px-4 py-3 text-fp-text whitespace-nowrap">{row[col]}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
