import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'
import Sidebar from '../components/Sidebar'
import { regionMemberIds } from '../lib/regions'
import { fetchGoals, indexGoals, recurringGoal, saveGoals, ACTIVITY_METRICS } from '../lib/goals'

const METRICS = [
  { key: 'calls',      label: 'Calls',       icon: '📞' },
  { key: 'emails',     label: 'Emails',       icon: '✉️' },
  { key: 'meetings',   label: 'Meetings',     icon: '🤝' },
  { key: 'notes',      label: 'Notes',        icon: '📝' },
  { key: 'proposals',  label: 'Proposals',    icon: '📄' },
  { key: 'deals_won',  label: 'Deals Won',    icon: '🏆' },
]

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
    return { start: start.toISOString(), end: end.toISOString(), label }
  } else {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
    const label = offset === 0 ? 'This Month'
      : offset === -1 ? 'Last Month'
      : start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    return { start: start.toISOString(), end: end.toISOString(), label }
  }
}

function ProgressBar({ value, target }) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : null
  const color = pct === null ? 'bg-fp-inset' : pct >= 100 ? 'bg-green-500' : pct >= 60 ? 'bg-yellow-500' : 'bg-red-400'
  return (
    <div className="w-full bg-fp-inset rounded-full h-1.5 mt-1.5">
      {pct !== null && (
        <div className={`h-1.5 rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      )}
    </div>
  )
}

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
  const [targets, setTargets] = useState([]) // rep_kpi_targets rows
  const [loading, setLoading] = useState(true)
  const [regionOnly, setRegionOnly] = useState(false)

  // Target editing state (manager only)
  const [editingRep, setEditingRep] = useState(null)
  const [targetDraft, setTargetDraft] = useState({})
  const [savingTarget, setSavingTarget] = useState(false)
  const [collapsed, setCollapsed] = useState({})

  // Drilldown modal
  const [drilldown, setDrilldown] = useState(null) // { rep, metricKey }
  const [drilldownData, setDrilldownData] = useState([])
  const [drilldownLoading, setDrilldownLoading] = useState(false)

  // Log activity modal
  const [logModal, setLogModal] = useState(null) // { rep }
  const [logForm, setLogForm] = useState({ type: 'call', clientQuery: '', clientId: null, proposalId: null, title: '', body: '', followUpDate: '' })
  const [clientSuggestions, setClientSuggestions] = useState([])
  const [clientProposals, setClientProposals] = useState([])
  const [clientContacts, setClientContacts] = useState([])
  const [logSaving, setLogSaving] = useState(false)

  useEffect(() => {
    if (!profile?.org_id) return
    load()
  }, [profile?.org_id, period, periodOffset])

  const load = async () => {
    setLoading(true)
    const { start, end } = getPeriodRange(period, periodOffset)
    const orgId = profile.org_id
    // Regional managers: only people in their region, and only their numbers
    const regionIds = await regionMemberIds(profile)
    const ids = regionIds ? [...regionIds] : null
    const inRegion = (q, col) => ids ? q.in(col, ids) : q
    setRegionOnly(!!regionIds)

    const [
      { data: repData },
      { data: actData },
      { data: mtgData },
      { data: propData },
      { data: wonData },
      goalRows,
    ] = await Promise.all([
      inRegion(supabase.from('profiles').select('id, full_name, org_role, role, deactivated_at').eq('org_id', orgId), 'id').order('full_name'),
      // Hand-logged activities have no source; `not source = 'system'` would silently drop them (NULL)
      inRegion(supabase.from('activities').select('user_id, type, created_at').eq('org_id', orgId).gte('created_at', start).lt('created_at', end).or('source.is.null,source.neq.system'), 'user_id'),
      inRegion(supabase.from('tasks').select('assigned_to, created_at').eq('org_id', orgId).gte('created_at', start).lt('created_at', end).not('meeting_type', 'is', null), 'assigned_to'),
      // New proposals created in the period (a revision isn't a new proposal)
      inRegion(supabase.from('proposals').select('user_id, created_at').eq('org_id', orgId).is('original_proposal_id', null).gte('created_at', start).lt('created_at', end), 'user_id'),
      // Deals closed won in the period, same rule as the dashboard (won date = updated_at)
      inRegion(supabase.from('proposals').select('user_id').eq('org_id', orgId).eq('status', 'Won').eq('is_current_revision', true).gte('updated_at', start).lt('updated_at', end), 'user_id'),
      fetchGoals(orgId),
    ])

    setReps(repData || [])
    setActivities(actData || [])
    setMeetings(mtgData || [])
    setProposals(propData || [])
    setWonDeals(wonData || [])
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

  // Compute actuals per rep
  const actuals = useMemo(() => {
    const map = {}
    ;(reps || []).forEach(r => { map[r.id] = { calls: 0, emails: 0, meetings: 0, notes: 0, proposals: 0, deals_won: 0 } })
    activities.forEach(a => {
      if (!map[a.user_id]) return
      if (a.type === 'call') map[a.user_id].calls++
      else if (a.type === 'email') map[a.user_id].emails++
      else if (a.type === 'meeting') map[a.user_id].meetings++
      else if (a.type === 'note') map[a.user_id].notes++
    })
    meetings.forEach(m => {
      if (!map[m.assigned_to]) return
      map[m.assigned_to].meetings++
    })
    proposals.forEach(p => { if (map[p.user_id]) map[p.user_id].proposals++ })
    wonDeals.forEach(p => { if (map[p.user_id]) map[p.user_id].deals_won++ })
    return map
  }, [reps, activities, meetings, proposals, wonDeals])

  // Target lookup helper
  const getTarget = (repId, metric) => {
    const t = targets.find(t => t.rep_id === repId && t.metric_type === metric)
    return t?.target_value ?? null
  }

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

  // Only show non-tech reps (admins, managers, reps)
  const salesReps = useMemo(() =>
    (reps || []).filter(r => !r.deactivated_at && !['technician', 'tech'].includes(r.org_role || r.role)),
  [reps])

  const isMyView = !canManage

  const displayReps = isMyView ? salesReps.filter(r => r.id === profile?.id) : salesReps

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

  const openLogModal = (rep) => {
    setLogForm({ type: 'call', clientQuery: '', clientId: null, proposalId: null, contactId: null, title: '', body: '', followUpDate: '' })
    setClientSuggestions([])
    setClientProposals([])
    setClientContacts([])
    setLogModal({ rep })
  }

  const searchClients = async (query) => {
    if (!query || query.length < 2) { setClientSuggestions([]); return }
    const q = `%${query}%`
    const [{ data: byCompany }, { data: byContact }] = await Promise.all([
      supabase.from('clients')
        .select('id, company, client_name')
        .eq('org_id', profile.org_id)
        .or(`company.ilike.${q},client_name.ilike.${q}`)
        .limit(5),
      supabase.from('client_contacts')
        .select('id, full_name, client_id, clients(id, company, client_name)')
        .eq('org_id', profile.org_id)
        .ilike('full_name', q)
        .limit(5),
    ])
    // Merge: contacts found via name → pull their parent client record
    const contactClients = (byContact || [])
      .filter(ct => ct.clients)
      .map(ct => ({ id: ct.clients.id, company: ct.clients.company, client_name: ct.clients.client_name, _matchedContact: ct.full_name }))
    // Dedupe by client id
    const seen = new Set((byCompany || []).map(c => c.id))
    const merged = [...(byCompany || []), ...contactClients.filter(c => !seen.has(c.id))]
    setClientSuggestions(merged.slice(0, 6))
  }

  const handleLogActivity = async () => {
    if (!logForm.title) return
    setLogSaving(true)
    await supabase.from('activities').insert({
      org_id: profile.org_id,
      user_id: logModal.rep.id,
      client_id: logForm.clientId || null,
      proposal_id: logForm.proposalId || null,
      contact_id: logForm.contactId || null,
      type: logForm.type,
      title: logForm.title,
      body: logForm.body || null,
    })
    if (logForm.followUpDate) {
      await supabase.from('tasks').insert({
        org_id: profile.org_id,
        user_id: logModal.rep.id,
        client_id: logForm.clientId || null,
        title: `Follow up: ${logForm.title}`,
        due_date: logForm.followUpDate,
        status: 'pending',
      })
    }
    setLogModal(null)
    setLogForm({ type: 'call', clientQuery: '', clientId: null, proposalId: null, contactId: null, title: '', body: '', followUpDate: '' })
    setClientSuggestions([])
    setClientProposals([])
    setClientContacts([])
    setLogSaving(false)
    load()
  }

  const toggleCollapse = (repId) =>
    setCollapsed(prev => ({ ...prev, [repId]: !prev[repId] }))

  const exportRepCSV = (rep) => {
    const stats = actuals[rep.id] || {}
    const periodLabel = getPeriodRange(period, periodOffset).label
    const rows = [
      ['Rep', 'Period', 'Metric', 'Actual', 'Target', '% to Target'],
      ...METRICS.map(m => {
        const actual = stats[m.key] ?? 0
        const target = getTarget(rep.id, m.key)
        const pct = target ? Math.round((actual / target) * 100) : ''
        return [rep.full_name, periodLabel, m.label, actual, target ?? '', pct]
      })
    ]
    const csv = rows.map(r => r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${rep.full_name.replace(/\s+/g, '_')}_KPIs_${periodLabel.replace(/\s+/g, '_')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} isSalesManager={isSalesManager} />
    <div className="flex-1 p-6 space-y-6 min-w-0">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-fp-text font-bold text-2xl">Sales KPIs</h1>
          <p className="text-fp-muted text-sm mt-0.5">Activity targets and actuals per rep</p>
          {regionOnly && <p className="text-fp-muted text-xs mt-1">Showing your region only</p>}
        </div>
        <div className="flex items-center gap-2">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => { setPeriod(p.key); setPeriodOffset(0) }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${period === p.key ? 'bg-fp-brand text-white' : 'bg-fp-inset text-fp-muted hover:text-fp-text'}`}>
              {p.label}
            </button>
          ))}
          <div className="flex items-center gap-1 bg-fp-inset rounded-lg px-1 py-1">
            <button onClick={() => setPeriodOffset(o => o - 1)}
              className="text-fp-muted hover:text-fp-text px-2 py-1 rounded transition-colors text-sm">‹</button>
            <span className="text-fp-text text-sm font-medium px-2 min-w-[110px] text-center">
              {getPeriodRange(period, periodOffset).label}
            </span>
            <button onClick={() => setPeriodOffset(o => o + 1)} disabled={periodOffset >= 0}
              className="text-fp-muted hover:text-fp-text px-2 py-1 rounded transition-colors text-sm disabled:opacity-30">›</button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-fp-muted text-sm">Loading...</div>
      ) : displayReps.length === 0 ? (
        <div className="text-fp-muted text-sm">No reps found.</div>
      ) : (
        <div className="space-y-4">
          {displayReps.map(rep => {
            const stats = actuals[rep.id] || {}
            const isEditing = editingRep === rep.id
            const isCollapsed = collapsed[rep.id] && !isEditing
            const hasAnyTarget = METRICS.some(m => getTarget(rep.id, m.key) !== null)
            return (
              <div key={rep.id} className="bg-fp-card rounded-xl border border-fp-border">
                {/* Header — always visible */}
                <div className="flex items-center justify-between p-5" style={{ paddingBottom: isCollapsed ? undefined : '1rem' }}>
                  <button
                    onClick={() => canManage && toggleCollapse(rep.id)}
                    className={`flex items-center gap-2 text-left ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    {canManage && (
                      <span className="text-fp-muted text-xs select-none">{isCollapsed ? '+' : '−'}</span>
                    )}
                    <div>
                      <p className="text-fp-text font-bold">{rep.full_name}</p>
                      <p className="text-fp-muted text-xs capitalize">{rep.org_role || rep.role || 'rep'}</p>
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    {!isEditing && (
                      <button onClick={() => openLogModal(rep)}
                        className="text-fp-brand hover:text-[#b5571f] text-xs font-semibold transition-colors px-3 py-1.5 rounded-lg bg-fp-inset border border-fp-border">
                        + Log Activity
                      </button>
                    )}
                    {canManage && !isEditing && !isCollapsed && (
                      <>
                        <button onClick={() => exportRepCSV(rep)}
                          className="text-fp-muted hover:text-fp-text text-xs transition-colors px-3 py-1.5 rounded-lg bg-fp-inset">
                          Export CSV
                        </button>
                        <button onClick={() => openEdit(rep)}
                          className="text-fp-muted hover:text-fp-text text-xs transition-colors px-3 py-1.5 rounded-lg bg-fp-inset">
                          {hasAnyTarget ? 'Edit Targets' : 'Set Targets'}
                        </button>
                      </>
                    )}
                    {canManage && !isEditing && isCollapsed && (
                      <button onClick={() => exportRepCSV(rep)}
                        className="text-fp-muted hover:text-fp-text text-xs transition-colors px-3 py-1.5 rounded-lg bg-fp-inset">
                        Export CSV
                      </button>
                    )}
                    {canManage && isEditing && (
                      <div className="flex gap-2">
                        <button onClick={() => setEditingRep(null)} className="text-fp-muted hover:text-fp-text text-xs transition-colors">Cancel</button>
                        <button onClick={saveTargets} disabled={savingTarget}
                          className="bg-fp-brand text-white text-xs px-3 py-1.5 rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                          {savingTarget ? 'Saving...' : 'Save Targets'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {!isCollapsed && isEditing ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 px-5 pb-5">
                    {METRICS.map(m => (
                      <div key={m.key} className="bg-fp-inset rounded-lg p-3">
                        <p className="text-fp-muted text-xs mb-2">{m.icon} {m.label} target ({period === 'weekly' ? 'week' : 'month'})</p>
                        <input
                          type="number" min="0"
                          value={targetDraft[m.key]}
                          onChange={e => setTargetDraft(prev => ({ ...prev, [m.key]: e.target.value }))}
                          placeholder={(() => { const f = targets.find(t => t.rep_id === rep.id && t.metric_type === m.key)?.fallback; return f != null ? `Default: ${f}` : 'No target' })()}
                          className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                        />
                        <p className="text-fp-muted text-xs mt-1.5">Actual this {period === 'weekly' ? 'week' : 'month'}: <span className="text-fp-text font-semibold">{stats[m.key] ?? 0}</span></p>
                      </div>
                    ))}
                  </div>
                ) : !isCollapsed ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 px-5 pb-5">
                    {METRICS.map(m => {
                      const actual = stats[m.key] ?? 0
                      const target = getTarget(rep.id, m.key)
                      const pct = target ? Math.min(100, Math.round((actual / target) * 100)) : null
                      return (
                        <button
                          key={m.key}
                          onClick={() => actual > 0 && openDrilldown(rep, m.key)}
                          className={`bg-fp-inset rounded-lg p-3 text-left transition-colors ${actual > 0 ? 'hover:bg-fp-border cursor-pointer' : 'cursor-default'}`}
                        >
                          <p className="text-fp-muted text-xs mb-1">{m.icon} {m.label}</p>
                          <div className="flex items-baseline gap-1">
                            <span className={`font-bold text-xl tabular-nums ${actual > 0 ? 'text-fp-brand' : 'text-fp-text'}`}>{actual}</span>
                            {target !== null && (
                              <span className="text-fp-muted text-xs">/ {target}</span>
                            )}
                          </div>
                          {target !== null && (
                            <>
                              <ProgressBar value={actual} target={target} />
                              <p className={`text-xs mt-1 font-semibold ${pct >= 100 ? 'text-green-400' : pct >= 60 ? 'text-yellow-500' : 'text-red-400'}`}>
                                {pct}%
                              </p>
                            </>
                          )}
                          {target === null && (
                            <p className="text-fp-muted text-xs mt-1">{actual > 0 ? 'Click to view' : 'No activity'}</p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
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
          {/* Modal header */}
          <div className="flex items-center justify-between p-5 border-b border-fp-border shrink-0">
            <div>
              <p className="text-fp-text font-bold">
                {METRICS.find(m => m.key === drilldown.metricKey)?.icon}{' '}
                {METRICS.find(m => m.key === drilldown.metricKey)?.label}
              </p>
              <p className="text-fp-muted text-xs mt-0.5">
                {drilldown.rep.full_name} · {getPeriodRange(period, periodOffset).label}
              </p>
            </div>
            <button onClick={() => setDrilldown(null)} className="text-fp-muted hover:text-fp-text text-xl leading-none">×</button>
          </div>

          {/* Modal body */}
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
                if (isProposal) {
                  navigate(`/proposal/${row.id}`)
                  setDrilldown(null)
                } else if (row.client_id) {
                  navigate(`/client/${row.client_id}`)
                  setDrilldown(null)
                }
              }
              const isNavigable = isProposal || !!row.client_id

              return (
                <div
                  key={row.id ?? i}
                  onClick={isNavigable ? handleRowClick : undefined}
                  className={`bg-fp-inset rounded-lg p-3 transition-colors ${isNavigable ? 'cursor-pointer hover:bg-fp-border' : ''}`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <p className="text-fp-text text-sm font-medium leading-snug">
                      {isProposal ? row.proposal_name : row.title}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-fp-muted text-xs">{date}</span>
                      {isNavigable && <span className="text-fp-muted text-xs">→</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-3 mt-1">
                    {client && <span className="text-fp-muted text-xs">🏢 {client}</span>}
                    {contact && <span className="text-fp-muted text-xs">🤝 {contact}</span>}
                    {isTask && row.meeting_type && <span className="text-fp-muted text-xs">📅 {row.meeting_type}</span>}
                    {isProposal && row.proposal_value > 0 && (
                      <span className="text-fp-muted text-xs">💰 ${row.proposal_value.toLocaleString()}</span>
                    )}
                    {isProposal && <span className="text-fp-muted text-xs">{row.status}</span>}
                  </div>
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
            <button onClick={() => setLogModal(null)} className="text-fp-muted hover:text-fp-text text-xl leading-none">×</button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto">
            {/* Type */}
            <div>
              <p className="text-fp-muted text-xs mb-2">Type</p>
              <div className="flex gap-2 flex-wrap">
                {[{ value: 'call', label: '📞 Call' }, { value: 'email', label: '✉️ Email' }, { value: 'meeting', label: '🤝 Meeting' }, { value: 'note', label: '📝 Note' }].map(t => (
                  <button key={t.value} onClick={() => setLogForm(f => ({ ...f, type: t.value }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${logForm.type === t.value ? 'bg-fp-brand text-white' : 'bg-fp-inset text-fp-muted hover:text-fp-text'}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Client */}
            <div className="relative">
              <p className="text-fp-muted text-xs mb-1.5">Client <span className="text-fp-muted">(optional)</span></p>
              <input
                type="text"
                value={logForm.clientQuery}
                onChange={e => {
                  const v = e.target.value
                  setLogForm(f => ({ ...f, clientQuery: v, clientId: null, proposalId: null, contactId: null }))
                  if (!v) { setClientProposals([]); setClientContacts([]) }
                  searchClients(v)
                }}
                onBlur={() => setTimeout(() => setClientSuggestions([]), 150)}
                placeholder="Search by company name..."
                style={{ fontSize: '16px' }}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
              />
              {clientSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 bg-fp-card border border-fp-border rounded-lg mt-1 z-10 shadow-lg overflow-hidden">
                  {clientSuggestions.map(c => (
                    <button key={c.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={async (e) => {
                        e.stopPropagation()
                        setLogForm(f => ({ ...f, clientQuery: c.company, clientId: c.id, proposalId: null, contactId: null }))
                        setClientSuggestions([])
                        const [{ data: props }, { data: contacts }] = await Promise.all([
                          supabase.from('proposals')
                            .select('id, proposal_name')
                            .eq('org_id', profile.org_id)
                            .eq('client_id', c.id)
                            .not('status', 'in', '("Won","Lost")')
                            .order('created_at', { ascending: false })
                            .limit(6),
                          supabase.from('client_contacts')
                            .select('id, full_name')
                            .eq('org_id', profile.org_id)
                            .eq('client_id', c.id)
                            .order('is_primary', { ascending: false })
                            .limit(8),
                        ])
                        setClientProposals(props || [])
                        // Prepend main POC if not already in client_contacts
                        const allContacts = contacts || []
                        if (c.client_name) {
                          const alreadyListed = allContacts.some(ct => ct.full_name === c.client_name)
                          if (!alreadyListed) {
                            allContacts.unshift({ id: null, full_name: c.client_name, isPOC: true })
                          }
                        }
                        setClientContacts(allContacts)
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-fp-text hover:bg-fp-inset transition-colors">
                      <span>{c.company}</span>
                      {c._matchedContact && (
                        <span className="text-fp-muted text-xs ml-2">· {c._matchedContact}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Contact picker */}
            {clientContacts.some(ct => ct.id) && (
              <div>
                <p className="text-fp-muted text-xs mb-1.5">Contact <span className="text-fp-muted">(optional)</span></p>
                <select
                  value={logForm.contactId || ''}
                  onChange={e => setLogForm(f => ({ ...f, contactId: e.target.value || null }))}
                  style={{ fontSize: '16px' }}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                >
                  <option value="">— Select contact —</option>
                  {clientContacts.filter(ct => ct.id).map(ct => (
                    <option key={ct.id} value={ct.id}>
                      {ct.full_name}{ct.isPOC ? ' (Main POC)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Proposal picker */}
            {clientProposals.length > 0 && (
              <div>
                <p className="text-fp-muted text-xs mb-1.5">Link to proposal <span className="text-fp-muted">(optional)</span></p>
                <select
                  value={logForm.proposalId || ''}
                  onChange={e => setLogForm(f => ({ ...f, proposalId: e.target.value || null }))}
                  style={{ fontSize: '16px' }}
                  className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
                >
                  <option value="">— Select proposal —</option>
                  {clientProposals.map(p => (
                    <option key={p.id} value={p.id}>{p.proposal_name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Title */}
            <div>
              <p className="text-fp-muted text-xs mb-1.5">Summary <span className="text-fp-brand">*</span></p>
              <input
                type="text"
                value={logForm.title}
                onChange={e => setLogForm(f => ({ ...f, title: e.target.value }))}
                placeholder={logForm.type === 'call' ? 'e.g. Called Marcus, left voicemail' : logForm.type === 'email' ? 'e.g. Sent follow-up on proposal' : logForm.type === 'meeting' ? 'e.g. Site walkthrough at HQ' : 'e.g. Client wants to revisit scope'}
                style={{ fontSize: '16px' }}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
              />
            </div>

            {/* Notes */}
            <div>
              <p className="text-fp-muted text-xs mb-1.5">Notes <span className="text-fp-muted">(optional)</span></p>
              <textarea
                value={logForm.body}
                onChange={e => setLogForm(f => ({ ...f, body: e.target.value }))}
                placeholder="What was discussed, objections, next steps..."
                rows={3}
                style={{ fontSize: '16px' }}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand resize-none"
              />
            </div>

            {/* Follow-up */}
            <div>
              <p className="text-fp-muted text-xs mb-1.5">Follow-up task <span className="text-fp-muted">(optional)</span></p>
              <input
                type="date"
                value={logForm.followUpDate}
                onChange={e => setLogForm(f => ({ ...f, followUpDate: e.target.value }))}
                min={new Date().toISOString().split('T')[0]}
                style={{ fontSize: '16px' }}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
              />
            </div>
          </div>

          <div className="flex gap-3 p-5 border-t border-fp-border shrink-0">
            <button onClick={() => setLogModal(null)} className="flex-1 text-fp-muted hover:text-fp-text text-sm py-2 rounded-lg bg-fp-inset transition-colors">
              Cancel
            </button>
            <button onClick={handleLogActivity} disabled={!logForm.title || logSaving}
              className="flex-1 bg-fp-brand text-white text-sm font-semibold py-2 rounded-lg hover:bg-[#b5571f] transition-colors disabled:opacity-50">
              {logSaving ? 'Saving...' : 'Log Activity'}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  )
}
