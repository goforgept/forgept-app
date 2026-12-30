import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'
import Sidebar from '../components/Sidebar'
import { regionMemberIds } from '../lib/regions'
import ActivityComposer from '../components/activity/ActivityComposer'
import { fetchGoals, indexGoals, recurringGoal, saveGoals, ACTIVITY_METRICS } from '../lib/goals'
import { Card, Ring, Initials, Empty } from '../dashboard/ui'
import { C } from '../dashboard/util'

// One color per activity type, used by the rings, the feed dots and the by-day chart
const METRICS = [
  { key: 'calls',     label: 'Calls',     color: C.blue },
  { key: 'emails',    label: 'Emails',    color: C.teal },
  { key: 'meetings',  label: 'Meetings',  color: C.violet },
  { key: 'notes',     label: 'Notes',     color: C.amber },
  { key: 'proposals', label: 'Proposals', color: C.orange },
  { key: 'deals_won', label: 'Deals Won', color: C.green },
]
const METRIC = Object.fromEntries(METRICS.map(m => [m.key, m]))
const ACTIVITY_TYPE_METRIC = { call: 'calls', email: 'emails', meeting: 'meetings', note: 'notes' }
// The by-day chart stacks the logged activity types (proposals and wins are in the feed and the table)
const DAY_METRICS = ['calls', 'emails', 'meetings', 'notes']

const PERIODS = [
  { key: 'weekly',  label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
]

function getPeriodRange(key, offset) {
  const now = new Date()
  if (key === 'weekly') {
    const day = now.getDay()
    const diff = now.getDate() - day + (day === 0 ? -6 : 1)
    const start = new Date(now)
    start.setDate(diff + offset * 7)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(start.getDate() + 7)
    const label = offset === 0 ? 'This Week'
      : offset === -1 ? 'Last Week'
      : start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' – ' + new Date(end - 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    return { start: start.toISOString(), end: end.toISOString(), label, startDate: start, endDate: end }
  } else {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
    const label = offset === 0 ? 'This Month'
      : offset === -1 ? 'Last Month'
      : start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    return { start: start.toISOString(), end: end.toISOString(), label, startDate: start, endDate: end }
  }
}

const pctColor = (pct) => pct >= 100 ? C.green : pct >= 60 ? C.amber : C.red
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// Counts per rep for a set of rows
function countByRep(reps, acts, mtgs, props, won) {
  const map = {}
  ;(reps || []).forEach(r => { map[r.id] = { calls: 0, emails: 0, meetings: 0, notes: 0, proposals: 0, deals_won: 0 } })
  acts.forEach(a => { const k = ACTIVITY_TYPE_METRIC[a.type]; if (k && map[a.user_id]) map[a.user_id][k]++ })
  mtgs.forEach(m => { if (map[m.assigned_to]) map[m.assigned_to].meetings++ })
  props.forEach(p => { if (map[p.user_id]) map[p.user_id].proposals++ })
  won.forEach(p => { if (map[p.user_id]) map[p.user_id].deals_won++ })
  return map
}

function MiniBar({ value, target }) {
  if (!target) return null
  const pct = Math.min(100, Math.round((value / target) * 100))
  return (
    <div className="w-full bg-fp-inset rounded-full h-1 mt-1">
      <div className="h-1 rounded-full transition-all" style={{ width: `${pct}%`, background: pctColor(pct) }} />
    </div>
  )
}

const Dot = ({ color }) => <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />

export default function SalesKPI({ isAdmin, isSalesManager, featureProposals = true, featureCRM = false }) {
  const { profile } = useProfile()
  const canManage = isAdmin || isSalesManager
  const navigate = useNavigate()

  const [period, setPeriod] = useState('monthly')
  const [periodOffset, setPeriodOffset] = useState(0)
  const [reps, setReps] = useState([])
  const [activities, setActivities] = useState([])
  const [meetings, setMeetings] = useState([])
  const [proposals, setProposals] = useState([])
  const [wonDeals, setWonDeals] = useState([])
  const [prev, setPrev] = useState({ activities: [], meetings: [], proposals: [], won: [] }) // last period, for the up/down change
  const [targets, setTargets] = useState([]) // per rep and metric, from Goals & Targets
  const [loading, setLoading] = useState(true)
  const [regionOnly, setRegionOnly] = useState(false)

  // Target editing state (manager only)
  const [editingRep, setEditingRep] = useState(null)
  const [targetDraft, setTargetDraft] = useState({})
  const [savingTarget, setSavingTarget] = useState(false)

  // Leaderboard sort
  const [sortKey, setSortKey] = useState('name')
  const [sortDir, setSortDir] = useState('asc')

  // Feed filters
  const [feedRep, setFeedRep] = useState('')
  const [feedType, setFeedType] = useState('')
  const [feedLimit, setFeedLimit] = useState(25)

  // Drilldown modal
  const [drilldown, setDrilldown] = useState(null) // { rep, metricKey }
  const [drilldownData, setDrilldownData] = useState([])
  const [drilldownLoading, setDrilldownLoading] = useState(false)

  // Log activity modal
  const [logModal, setLogModal] = useState(null) // { rep }

  const load = async () => {
    setLoading(true)
    const { start, end } = getPeriodRange(period, periodOffset)
    const { start: pStart, end: pEnd } = getPeriodRange(period, periodOffset - 1)
    const orgId = profile.org_id
    // Regional managers: only people in their region, and only their numbers
    const regionIds = await regionMemberIds(profile)
    const ids = regionIds ? [...regionIds] : null
    const inRegion = (q, col) => ids ? q.in(col, ids) : q
    setRegionOnly(!!regionIds)

    // Hand-logged activities have no source; `not source = 'system'` would silently drop them (NULL)
    const actQ = (cols, s, e) => inRegion(supabase.from('activities').select(cols).eq('org_id', orgId).gte('created_at', s).lt('created_at', e).or('source.is.null,source.neq.system'), 'user_id')
    const mtgQ = (cols, s, e) => inRegion(supabase.from('tasks').select(cols).eq('org_id', orgId).gte('created_at', s).lt('created_at', e).not('meeting_type', 'is', null), 'assigned_to')
    // New proposals created in the period (a revision isn't a new proposal)
    const propQ = (cols, s, e) => inRegion(supabase.from('proposals').select(cols).eq('org_id', orgId).is('original_proposal_id', null).gte('created_at', s).lt('created_at', e), 'user_id')
    // Deals closed won in the period, same rule as the dashboard (won date = updated_at)
    const wonQ = (cols, s, e) => inRegion(supabase.from('proposals').select(cols).eq('org_id', orgId).eq('status', 'Won').eq('is_current_revision', true).gte('updated_at', s).lt('updated_at', e), 'user_id')

    const [
      { data: repData },
      { data: actData },
      { data: mtgData },
      { data: propData },
      { data: wonData },
      goalRows,
      { data: pAct }, { data: pMtg }, { data: pProp }, { data: pWon },
    ] = await Promise.all([
      inRegion(supabase.from('profiles').select('id, full_name, org_role, role, deactivated_at').eq('org_id', orgId), 'id').order('full_name'),
      actQ('id, user_id, type, title, body, created_at, client_id, clients(company, client_name)', start, end),
      mtgQ('id, assigned_to, title, meeting_type, created_at, client_id', start, end),
      propQ('id, user_id, proposal_name, company, proposal_value, created_at', start, end),
      wonQ('id, user_id, proposal_name, company, proposal_value, updated_at', start, end),
      fetchGoals(orgId),
      actQ('user_id, type', pStart, pEnd),
      mtgQ('assigned_to', pStart, pEnd),
      propQ('user_id', pStart, pEnd),
      wonQ('user_id', pStart, pEnd),
    ])

    setReps(repData || [])
    setActivities(actData || [])
    setMeetings(mtgData || [])
    setProposals(propData || [])
    setWonDeals(wonData || [])
    setPrev({ activities: pAct || [], meetings: pMtg || [], proposals: pProp || [], won: pWon || [] })
    // Activity goals live in Goals & Targets: each rep's override, else the default for everyone
    const gIdx = indexGoals(goalRows || [])
    const gp = period === 'weekly' ? 'week' : 'month'
    setTargets((repData || []).flatMap(r => ACTIVITY_METRICS.map(m => {
      const v = recurringGoal(gIdx, r.id, m.key, gp)
      return v == null ? null : { rep_id: r.id, metric_type: m.key, target_value: v, own: gIdx.has(`${r.id}|${m.key}|${gp}|*`),
        fallback: recurringGoal(gIdx, r.id, m.key, gp, { skipOwn: true }) }
    }).filter(Boolean)))
    setLoading(false)
  }

  useEffect(() => {
    if (!profile?.org_id) return
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.org_id, period, periodOffset])

  useEffect(() => { setFeedLimit(25) }, [feedRep, feedType, period, periodOffset])

  // Only show non-tech reps (admins, managers, reps)
  const salesReps = useMemo(() =>
    (reps || []).filter(r => !r.deactivated_at && !['technician', 'tech'].includes(r.org_role || r.role)),
  [reps])
  const isMyView = !canManage
  const displayReps = useMemo(() => isMyView ? salesReps.filter(r => r.id === profile?.id) : salesReps, [isMyView, salesReps, profile?.id])
  const shownIds = useMemo(() => new Set(displayReps.map(r => r.id)), [displayReps])
  const repName = useMemo(() => Object.fromEntries((reps || []).map(r => [r.id, r.full_name])), [reps])

  const actuals = useMemo(() => countByRep(reps, activities, meetings, proposals, wonDeals), [reps, activities, meetings, proposals, wonDeals])
  const prevActuals = useMemo(() => countByRep(reps, prev.activities, prev.meetings, prev.proposals, prev.won), [reps, prev])

  const targetIdx = useMemo(() => new Map(targets.map(t => [`${t.rep_id}|${t.metric_type}`, t.target_value])), [targets])
  const getTarget = (repId, metric) => targetIdx.get(`${repId}|${metric}`) ?? null

  // Team totals (only the reps shown) and the team target = sum of the targets that are set
  const team = useMemo(() => Object.fromEntries(METRICS.map(m => {
    let actual = 0, previous = 0, target = 0, anyTarget = false
    displayReps.forEach(r => {
      actual += actuals[r.id]?.[m.key] || 0
      previous += prevActuals[r.id]?.[m.key] || 0
      const t = getTarget(r.id, m.key)
      if (t != null) { target += t; anyTarget = true }
    })
    return [m.key, { actual, previous, target: anyTarget ? target : null }]
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [displayReps, actuals, prevActuals, targetIdx])

  // Leaderboard rows, sorted
  const sortedReps = useMemo(() => {
    const rows = [...displayReps]
    rows.sort((a, b) => {
      const v = sortKey === 'name'
        ? (a.full_name || '').localeCompare(b.full_name || '')
        : (actuals[a.id]?.[sortKey] || 0) - (actuals[b.id]?.[sortKey] || 0)
      return sortDir === 'asc' ? v : -v
    })
    return rows
  }, [displayReps, actuals, sortKey, sortDir])
  const sortBy = (key) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir(key === 'name' ? 'asc' : 'desc') }
  }

  // Activity feed: logged activities, scheduled meetings, new proposals and deals won, newest first
  const feed = useMemo(() => {
    const items = [
      ...activities.filter(a => ACTIVITY_TYPE_METRIC[a.type]).map(a => ({
        id: `a-${a.id}`, metric: ACTIVITY_TYPE_METRIC[a.type], rep: a.user_id, at: a.created_at,
        title: a.title || METRIC[ACTIVITY_TYPE_METRIC[a.type]].label.replace(/s$/, ''),
        client: a.clients?.company || a.clients?.client_name || '', body: a.body,
        to: a.client_id ? `/client/${a.client_id}` : null,
      })),
      ...meetings.map(m => ({
        id: `t-${m.id}`, metric: 'meetings', rep: m.assigned_to, at: m.created_at,
        title: m.title || 'Meeting', client: m.meeting_type || '', to: m.client_id ? `/client/${m.client_id}` : null,
      })),
      ...proposals.map(p => ({
        id: `p-${p.id}`, metric: 'proposals', rep: p.user_id, at: p.created_at,
        title: `New proposal: ${p.proposal_name || 'Untitled'}`, client: p.company || '',
        value: p.proposal_value, to: `/proposal/${p.id}`,
      })),
      ...wonDeals.map(p => ({
        id: `w-${p.id}`, metric: 'deals_won', rep: p.user_id, at: p.updated_at,
        title: `Won: ${p.proposal_name || 'Untitled'}`, client: p.company || '',
        value: p.proposal_value, to: `/proposal/${p.id}`,
      })),
    ]
    return items
      .filter(i => shownIds.has(i.rep) && (!feedRep || i.rep === feedRep) && (!feedType || i.metric === feedType))
      .sort((a, b) => new Date(b.at) - new Date(a.at))
  }, [activities, meetings, proposals, wonDeals, shownIds, feedRep, feedType])

  // Activity by day, stacked by type
  const byDay = useMemo(() => {
    const { startDate, endDate } = getPeriodRange(period, periodOffset)
    const days = []
    for (let d = new Date(startDate); d < endDate; d.setDate(d.getDate() + 1)) {
      days.push({ date: new Date(d), key: dayKey(d), calls: 0, emails: 0, meetings: 0, notes: 0 })
    }
    const idx = Object.fromEntries(days.map((d, i) => [d.key, i]))
    const add = (iso, metric, rep) => {
      if (!shownIds.has(rep)) return
      const i = idx[dayKey(new Date(iso))]
      if (i != null) days[i][metric]++
    }
    activities.forEach(a => { const k = ACTIVITY_TYPE_METRIC[a.type]; if (k) add(a.created_at, k, a.user_id) })
    meetings.forEach(m => add(m.created_at, 'meetings', m.assigned_to))
    const max = Math.max(1, ...days.map(d => DAY_METRICS.reduce((s, k) => s + d[k], 0)))
    return { days, max }
  }, [activities, meetings, shownIds, period, periodOffset])

  const openEdit = (rep) => {
    const draft = {}
    // Only the rep's own overrides; blank fields fall back to the default for everyone
    METRICS.forEach(m => { draft[m.key] = targets.find(t => t.rep_id === rep.id && t.metric_type === m.key && t.own)?.target_value ?? '' })
    setTargetDraft(draft)
    setEditingRep(rep.id)
  }

  const saveTargets = async () => {
    setSavingTarget(true)
    // Writes this rep's activity goals to Goals & Targets (blank = use the default for everyone)
    await saveGoals(profile.org_id, profile.id, METRICS.map(m => ({
      profileId: editingRep,
      metric: m.key,
      periodType: period === 'weekly' ? 'week' : 'month',
      periodStart: null,
      value: targetDraft[m.key] === '' || targetDraft[m.key] === null || parseInt(targetDraft[m.key]) === 0 ? null : parseInt(targetDraft[m.key]),
    })))

    setEditingRep(null)
    load()
    setSavingTarget(false)
  }

  const openDrilldown = async (rep, metricKey) => {
    const metric = METRICS.find(m => m.key === metricKey)
    if (!metric) return
    setDrilldown({ rep, metricKey })
    setDrilldownData([])
    setDrilldownLoading(true)
    const { start, end } = getPeriodRange(period, periodOffset)
    const orgId = profile.org_id

    if (['calls', 'emails', 'notes'].includes(metricKey)) {
      const typeMap = { calls: 'call', emails: 'email', notes: 'note' }
      const { data } = await supabase
        .from('activities')
        .select('id, title, body, created_at, client_id, client_contacts(full_name), clients(company, client_name)')
        .eq('org_id', orgId)
        .eq('user_id', rep.id)
        .eq('type', typeMap[metricKey])
        .gte('created_at', start).lt('created_at', end)
        .order('created_at', { ascending: false })
      setDrilldownData(data || [])
    } else if (metricKey === 'meetings') {
      const [{ data: taskMtgs }, { data: actMtgs }] = await Promise.all([
        supabase.from('tasks')
          .select('id, title, meeting_type, due_date, created_at, client_id, client_contacts(full_name)')
          .eq('org_id', orgId)
          .eq('assigned_to', rep.id)
          .not('meeting_type', 'is', null)
          .gte('created_at', start).lt('created_at', end)
          .order('created_at', { ascending: false }),
        supabase.from('activities')
          .select('id, title, body, created_at, client_id, client_contacts(full_name), clients(company, client_name)')
          .eq('org_id', orgId)
          .eq('user_id', rep.id)
          .eq('type', 'meeting')
          .gte('created_at', start).lt('created_at', end)
          .order('created_at', { ascending: false }),
      ])
      const combined = [
        ...(taskMtgs || []).map(t => ({ ...t, _source: 'task' })),
        ...(actMtgs || []).map(a => ({ ...a, _source: 'activity' })),
      ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      setDrilldownData(combined)
    } else if (metricKey === 'proposals' || metricKey === 'deals_won') {
      let q = supabase.from('proposals')
        .select('id, proposal_name, proposal_value, status, created_at, company, client_id')
        .eq('org_id', orgId)
        .eq('user_id', rep.id)
      // Match the counts: new proposals by created date, won deals by the date they closed
      q = metricKey === 'deals_won'
        ? q.eq('status', 'Won').eq('is_current_revision', true).gte('updated_at', start).lt('updated_at', end).order('updated_at', { ascending: false })
        : q.is('original_proposal_id', null).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false })
      const { data } = await q
      setDrilldownData(data || [])
    }

    setDrilldownLoading(false)
  }

  const openLogModal = (rep) => setLogModal({ rep })

  const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const downloadCSV = (rows, filename) => {
    const csv = rows.map(r => r.map(csvCell).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }
  const exportCSV = (repList) => {
    const periodLabel = getPeriodRange(period, periodOffset).label
    const rows = [['Rep', 'Period', 'Metric', 'Actual', 'Target', '% to Target']]
    repList.forEach(rep => METRICS.forEach(m => {
      const actual = actuals[rep.id]?.[m.key] ?? 0
      const target = getTarget(rep.id, m.key)
      rows.push([rep.full_name, periodLabel, m.label, actual, target ?? '', target ? Math.round((actual / target) * 100) : ''])
    }))
    const who = repList.length === 1 ? repList[0].full_name : 'Team'
    downloadCSV(rows, `${who.replace(/\s+/g, '_')}_KPIs_${periodLabel.replace(/\s+/g, '_')}.csv`)
  }

  const range = getPeriodRange(period, periodOffset)
  const vsLabel = period === 'weekly' ? 'vs last week' : 'vs last month'
  const me = displayReps[0]

  return (
    <>
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} isSalesManager={isSalesManager} />
    <div className="flex-1 p-4 md:p-6 space-y-5 min-w-0">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-fp-text font-bold text-2xl">Sales KPIs</h1>
          <p className="text-fp-muted text-sm mt-0.5">{isMyView ? 'Your activity against your targets' : 'Team activity, targets and what everyone has been working on'}</p>
          {regionOnly && <p className="text-fp-muted text-xs mt-1">Showing your region only</p>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMyView && me && (
            <button onClick={() => openLogModal(me)} className="bg-fp-brand text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-[#b5571f]">
              + Log Activity
            </button>
          )}
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => { setPeriod(p.key); setPeriodOffset(0) }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${period === p.key ? 'bg-fp-brand text-white' : 'bg-fp-card text-fp-muted hover:text-fp-text border border-fp-border'}`}>
              {p.label}
            </button>
          ))}
          <div className="flex items-center gap-1 bg-fp-card border border-fp-border rounded-lg px-1 py-1">
            <button onClick={() => setPeriodOffset(o => o - 1)} aria-label="Previous period"
              className="text-fp-muted hover:text-fp-text px-2 py-1 rounded transition-colors text-sm">‹</button>
            <span className="text-fp-text text-sm font-medium px-2 min-w-[110px] text-center">{range.label}</span>
            <button onClick={() => setPeriodOffset(o => o + 1)} disabled={periodOffset >= 0} aria-label="Next period"
              className="text-fp-muted hover:text-fp-text px-2 py-1 rounded transition-colors text-sm disabled:opacity-30">›</button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-fp-muted text-sm">Loading...</div>
      ) : displayReps.length === 0 ? (
        <div className="text-fp-muted text-sm">No reps found.</div>
      ) : (
        <>
          {/* Summary rings */}
          <section className="bg-fp-card border border-fp-border rounded-2xl p-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
              {METRICS.map(m => {
                const t = team[m.key]
                const pct = t.target ? Math.round((t.actual / t.target) * 100) : null
                const diff = t.actual - t.previous
                const change = t.previous > 0 ? Math.round((diff / t.previous) * 100) : null
                return (
                  <div key={m.key} className="flex items-center gap-3 min-w-0">
                    <Ring pct={pct ?? (t.actual > 0 ? 100 : 0)} color={pct != null ? pctColor(pct) : m.color} size={56} stroke={4}
                      center={pct != null ? `${Math.min(pct, 999)}%` : null} title={pct != null ? `${pct}% of target` : 'No target set'} />
                    <div className="min-w-0">
                      <p className="text-fp-muted text-[11px] font-semibold uppercase tracking-[0.06em] flex items-center gap-1.5"><Dot color={m.color} />{m.label}</p>
                      <p className="text-fp-text text-xl font-bold tabular-nums leading-tight">
                        {t.actual}{t.target != null && <span className="text-fp-muted text-sm font-normal"> / {t.target}</span>}
                      </p>
                      <p className={`text-xs tabular-nums ${diff > 0 ? 'text-green-400' : diff < 0 ? 'text-red-400' : 'text-fp-muted'}`} title={`${t.previous} ${vsLabel}`}>
                        {diff > 0 ? '▲' : diff < 0 ? '▼' : '–'} {change != null ? `${Math.abs(change)}%` : diff !== 0 ? Math.abs(diff) : 'no change'} <span className="text-fp-muted">{vsLabel}</span>
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
            <div className="space-y-5 min-w-0">
              {/* Leaderboard (managers) */}
              {!isMyView && (
                <Card title="Leaderboard" sub={`${range.label} · click a number to see the records`}
                  right={<button onClick={() => exportCSV(sortedReps)} className="text-fp-muted hover:text-fp-text text-xs px-3 py-1.5 rounded-lg bg-fp-inset border border-fp-border">Export CSV</button>}>
                  <div className="overflow-x-auto -mx-5 px-5">
                    <table className="w-full text-sm min-w-[720px]">
                      <thead>
                        <tr className="text-fp-muted text-xs border-b border-fp-border">
                          <th className="text-left font-medium py-2 pr-3">
                            <button onClick={() => sortBy('name')} className="hover:text-fp-text">Rep {sortKey === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}</button>
                          </th>
                          {METRICS.map(m => (
                            <th key={m.key} className="text-left font-medium py-2 px-2">
                              <button onClick={() => sortBy(m.key)} className="hover:text-fp-text flex items-center gap-1.5 whitespace-nowrap">
                                <Dot color={m.color} />{m.label} {sortKey === m.key ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                              </button>
                            </th>
                          ))}
                          <th className="py-2 pl-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedReps.map(rep => {
                          const stats = actuals[rep.id] || {}
                          const isEditing = editingRep === rep.id
                          const hasAnyTarget = METRICS.some(m => getTarget(rep.id, m.key) !== null)
                          return [
                            <tr key={rep.id} className="border-b border-fp-border/60 hover:bg-fp-hover/40">
                              <td className="py-2.5 pr-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <Initials name={rep.full_name} />
                                  <div className="min-w-0">
                                    <p className="text-fp-text font-medium truncate">{rep.full_name}</p>
                                    <p className="text-fp-muted text-xs capitalize">{rep.org_role || rep.role || 'rep'}</p>
                                  </div>
                                </div>
                              </td>
                              {METRICS.map(m => {
                                const actual = stats[m.key] ?? 0
                                const target = getTarget(rep.id, m.key)
                                return (
                                  <td key={m.key} className="py-2.5 px-2 align-middle">
                                    <button onClick={() => actual > 0 && openDrilldown(rep, m.key)} disabled={actual === 0}
                                      className={`w-full max-w-[90px] text-left rounded px-1 -mx-1 ${actual > 0 ? 'hover:bg-fp-inset cursor-pointer' : 'cursor-default'}`}>
                                      <span className={`tabular-nums font-semibold ${actual > 0 ? 'text-fp-text' : 'text-fp-muted'}`}>{actual}</span>
                                      {target != null && <span className="text-fp-muted text-xs tabular-nums"> / {target}</span>}
                                      <MiniBar value={actual} target={target} />
                                    </button>
                                  </td>
                                )
                              })}
                              <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                                <button onClick={() => openLogModal(rep)} className="text-fp-brand hover:opacity-80 text-xs font-semibold px-2 py-1">Log</button>
                                {canManage && (
                                  <button onClick={() => isEditing ? setEditingRep(null) : openEdit(rep)} className="text-fp-muted hover:text-fp-text text-xs px-2 py-1">
                                    {isEditing ? 'Close' : hasAnyTarget ? 'Targets' : 'Set targets'}
                                  </button>
                                )}
                                <button onClick={() => exportCSV([rep])} className="text-fp-muted hover:text-fp-text text-xs px-2 py-1">CSV</button>
                              </td>
                            </tr>,
                            isEditing && (
                              <tr key={`${rep.id}-edit`} className="border-b border-fp-border/60">
                                <td colSpan={METRICS.length + 2} className="py-3">
                                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                    {METRICS.map(m => (
                                      <div key={m.key} className="bg-fp-inset rounded-lg p-3">
                                        <label htmlFor={`tgt-${rep.id}-${m.key}`} className="text-fp-muted text-xs mb-2 block">{m.label} target ({period === 'weekly' ? 'week' : 'month'})</label>
                                        <input id={`tgt-${rep.id}-${m.key}`} type="number" min="0"
                                          value={targetDraft[m.key]}
                                          onChange={e => setTargetDraft(prev => ({ ...prev, [m.key]: e.target.value }))}
                                          placeholder={(() => { const f = targets.find(t => t.rep_id === rep.id && t.metric_type === m.key)?.fallback; return f != null ? `Default: ${f}` : 'No target' })()}
                                          className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand" />
                                      </div>
                                    ))}
                                  </div>
                                  <div className="flex justify-end gap-2 mt-3">
                                    <button onClick={() => setEditingRep(null)} className="text-fp-muted hover:text-fp-text text-xs px-3 py-1.5">Cancel</button>
                                    <button onClick={saveTargets} disabled={savingTarget}
                                      className="bg-fp-brand text-white text-xs px-3 py-1.5 rounded-lg hover:bg-[#b5571f] disabled:opacity-50">
                                      {savingTarget ? 'Saving...' : 'Save Targets'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ),
                          ]
                        })}
                      </tbody>
                      {sortedReps.length > 1 && (
                        <tfoot>
                          <tr className="text-fp-text font-semibold">
                            <td className="pt-3 pr-3">Team</td>
                            {METRICS.map(m => (
                              <td key={m.key} className="pt-3 px-2 tabular-nums">
                                {team[m.key].actual}{team[m.key].target != null && <span className="text-fp-muted text-xs font-normal"> / {team[m.key].target}</span>}
                              </td>
                            ))}
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </Card>
              )}

              {/* Activity by day */}
              <Card title="Activity by day" sub={`Calls, emails, meetings and notes · ${range.label}`}
                right={
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {DAY_METRICS.map(k => (
                      <span key={k} className="text-fp-muted text-xs flex items-center gap-1.5"><Dot color={METRIC[k].color} />{METRIC[k].label}</span>
                    ))}
                  </div>
                }>
                <div className="flex items-end gap-[3px] h-40" role="img" aria-label="Activity by day">
                  {byDay.days.map(d => {
                    const total = DAY_METRICS.reduce((s, k) => s + d[k], 0)
                    const isToday = dayKey(new Date()) === d.key
                    const isFuture = d.date > new Date()
                    const label = d.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
                    return (
                      <div key={d.key} className="flex-1 h-full flex flex-col min-w-0"
                        title={`${label}: ${total} total${total ? ' · ' + DAY_METRICS.filter(k => d[k]).map(k => `${d[k]} ${METRIC[k].label.toLowerCase()}`).join(', ') : ''}`}>
                        <div className="flex-1 flex flex-col justify-end min-h-0">
                          {total > 0 ? (
                            <div className="flex flex-col-reverse gap-[2px] w-full" style={{ height: `${(total / byDay.max) * 100}%` }}>
                              {DAY_METRICS.filter(k => d[k]).map(k => (
                                <div key={k} className="w-full last:rounded-t-[4px]" style={{ background: METRIC[k].color, flexGrow: d[k] }} />
                              ))}
                            </div>
                          ) : (
                            <div className={`w-full h-[2px] rounded ${isFuture ? 'opacity-30' : ''} bg-fp-border`} />
                          )}
                        </div>
                        <span className={`text-[10px] text-center mt-1 tabular-nums ${isToday ? 'text-fp-brand font-semibold' : 'text-fp-muted'}`}>
                          {period === 'weekly' ? d.date.toLocaleDateString('en-US', { weekday: 'short' }) : (d.date.getDate() === 1 || d.date.getDate() % 5 === 0 ? d.date.getDate() : '')}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </Card>
            </div>

            {/* Activity feed */}
            <Card title="Activity feed" sub={`${feed.length} ${feed.length === 1 ? 'item' : 'items'} · ${range.label}`}>
              <div className="flex gap-2">
                {!isMyView && (
                  <select aria-label="Filter by rep" value={feedRep} onChange={e => setFeedRep(e.target.value)}
                    className="flex-1 min-w-0 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
                    <option value="">All reps</option>
                    {displayReps.map(r => <option key={r.id} value={r.id}>{r.full_name}</option>)}
                  </select>
                )}
                <select aria-label="Filter by type" value={feedType} onChange={e => setFeedType(e.target.value)}
                  className="flex-1 min-w-0 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand">
                  <option value="">All types</option>
                  {METRICS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </div>
              {feed.length === 0 ? (
                <Empty>Nothing logged {range.label.toLowerCase().startsWith('this') ? range.label.toLowerCase() : `in ${range.label}`}.</Empty>
              ) : (
                <ol className="space-y-0.5 xl:max-h-[720px] xl:overflow-y-auto -mx-2 px-2">
                  {feed.slice(0, feedLimit).map(item => {
                    const m = METRIC[item.metric]
                    const Tag = item.to ? 'button' : 'div'
                    return (
                      <li key={item.id}>
                        <Tag onClick={item.to ? () => navigate(item.to) : undefined}
                          className={`w-full text-left flex gap-3 rounded-lg px-2 py-2.5 ${item.to ? 'hover:bg-fp-hover/60 transition-colors' : ''}`}>
                          <span className="mt-1.5"><Dot color={m.color} /></span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="text-fp-text text-sm font-medium truncate">{item.title}</span>
                              <span className="text-fp-muted text-[11px] whitespace-nowrap tabular-nums" title={new Date(item.at).toLocaleString()}>{timeAgo(item.at)}</span>
                            </span>
                            <span className="block text-fp-muted text-xs truncate">
                              {[!isMyView && repName[item.rep], m.label.replace(/s$/, '').replace('Deals Won', 'Deal won'), item.client, item.value > 0 && `$${Math.round(item.value).toLocaleString('en-US')}`].filter(Boolean).join(' · ')}
                            </span>
                            {item.body && <span className="block text-fp-muted text-xs mt-0.5 line-clamp-1">{item.body}</span>}
                          </span>
                        </Tag>
                      </li>
                    )
                  })}
                  {feed.length > feedLimit && (
                    <li>
                      <button onClick={() => setFeedLimit(n => n + 25)} className="w-full text-fp-brand hover:opacity-80 text-xs font-semibold py-2">
                        Show more ({feed.length - feedLimit} left)
                      </button>
                    </li>
                  )}
                </ol>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
    </div>

    {/* Drilldown modal */}
    {drilldown && (
      <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 px-0 sm:px-4" onClick={() => setDrilldown(null)}>
        <div
          className="bg-fp-card w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[80vh] flex flex-col"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between p-5 border-b border-fp-border shrink-0">
            <div>
              <p className="text-fp-text font-bold flex items-center gap-2">
                <Dot color={METRIC[drilldown.metricKey]?.color} />{METRIC[drilldown.metricKey]?.label}
              </p>
              <p className="text-fp-muted text-xs mt-0.5">{drilldown.rep.full_name} · {range.label}</p>
            </div>
            <button onClick={() => setDrilldown(null)} aria-label="Close" className="text-fp-muted hover:text-fp-text text-xl leading-none">×</button>
          </div>

          <div className="overflow-y-auto p-5 space-y-2">
            {drilldownLoading ? (
              <p className="text-fp-muted text-sm">Loading...</p>
            ) : drilldownData.length === 0 ? (
              <p className="text-fp-muted text-sm">No records found.</p>
            ) : drilldownData.map((row, i) => {
              const isProposal = drilldown.metricKey === 'proposals' || drilldown.metricKey === 'deals_won'
              const isTask = row._source === 'task'
              const client = row.company || row.clients?.company || row.clients?.client_name || ''
              const contact = row.client_contacts?.full_name || ''
              const date = isTask
                ? (row.due_date || new Date(row.created_at).toLocaleDateString())
                : new Date(row.created_at).toLocaleDateString()
              const handleRowClick = () => {
                if (isProposal) { navigate(`/proposal/${row.id}`); setDrilldown(null) }
                else if (row.client_id) { navigate(`/client/${row.client_id}`); setDrilldown(null) }
              }
              const isNavigable = isProposal || !!row.client_id
              const meta = [
                client,
                contact && `Contact: ${contact}`,
                isTask && row.meeting_type,
                isProposal && row.proposal_value > 0 && `$${row.proposal_value.toLocaleString()}`,
                isProposal && row.status,
              ].filter(Boolean)

              return (
                <div
                  key={row.id ?? i}
                  onClick={isNavigable ? handleRowClick : undefined}
                  className={`bg-fp-inset rounded-lg p-3 transition-colors ${isNavigable ? 'cursor-pointer hover:bg-fp-border' : ''}`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <p className="text-fp-text text-sm font-medium leading-snug">{isProposal ? row.proposal_name : row.title}</p>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-fp-muted text-xs">{date}</span>
                      {isNavigable && <span className="text-fp-muted text-xs">→</span>}
                    </div>
                  </div>
                  {meta.length > 0 && <p className="text-fp-muted text-xs mt-1">{meta.join(' · ')}</p>}
                  {!isProposal && row.body && (
                    <p className="text-fp-muted text-xs mt-1 italic line-clamp-2">{row.body}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )}

    {/* Log Activity modal */}
    {logModal && (
      <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 px-0 sm:px-4" onClick={() => setLogModal(null)}>
        <div
          className="bg-fp-card w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[90dvh]"
          onClick={e => e.stopPropagation()}
          onTouchStart={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between p-5 border-b border-fp-border shrink-0">
            <div>
              <p className="text-fp-text font-bold">Log Activity</p>
              <p className="text-fp-muted text-xs mt-0.5">{logModal.rep.full_name}</p>
            </div>
            <button onClick={() => setLogModal(null)} aria-label="Close" className="text-fp-muted hover:text-fp-text text-xl leading-none">×</button>
          </div>

          <div className="p-4 overflow-y-auto">
            <ActivityComposer
              orgId={profile.org_id}
              userId={logModal.rep.id}
              createdBy={profile.id}
              searchClients
              autoFocus
              onSaved={() => { setLogModal(null); load() }}
              onCancel={() => setLogModal(null)}
            />
          </div>
        </div>
      </div>
    )}
    </>
  )
}
