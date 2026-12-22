import { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { usePermissions } from '../hooks/usePermissions'
import { useTags, TagList, TagFilter, matchTagFilter, EMPTY_TAG_FILTER, BulkTagBar } from '../components/tags/tags'
import { isOnDeal, mineOrTeamFilter } from '../lib/dealTeam'
import { stageOf, stageProbability, closeDateStatus, closingThisMonth } from '../lib/pipeline'
import MarginOrMsrp from '../components/MarginOrMsrp'

export default function Proposals({ isAdmin, featureProposals = true, featureCRM = false }) {
  const [proposals, setProposals] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilters, setStatusFilters] = useState(new Set())
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false)
  const [dateDropdownOpen, setDateDropdownOpen] = useState(false)
  const dateDropdownRef = useRef(null)
  const [showArchived, setShowArchived] = useState(false)
  const [closingSoon, setClosingSoon] = useState(false)
  const [closingMonth, setClosingMonth] = useState(false)   // 'Closing this month' card filter
  const [stages, setStages] = useState([])                 // pipeline stages, for each deal's % to close
  const [sortBy, setSortBy] = useState('newest')
  const [clientTypeFilter, setClientTypeFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState(EMPTY_TAG_FILTER)
  const [teamFilter, setTeamFilter] = useState('')
  const [teamPeople, setTeamPeople] = useState([])
  const tagApi = useTags(['client', 'proposal'])
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [dateRange, setDateRange] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const statusDropdownRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()
  const { canWrite, scope } = usePermissions()

  useEffect(() => {
    const handler = (e) => {
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(e.target)) setStatusDropdownOpen(false)
      if (dateDropdownRef.current && !dateDropdownRef.current.contains(e.target)) setDateDropdownOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    fetchOrgAndProposals()

    const params = new URLSearchParams(location.search)
    const status = params.get('status')
    const rep = params.get('rep')
    const dr = params.get('dateRange')

    if (status === 'Won') setStatusFilters(new Set(['Won']))
    else if (status === 'Lost') setStatusFilters(new Set(['Lost']))
    else if (status === 'Draft') setStatusFilters(new Set(['Draft']))
    else if (status === 'Sent') setStatusFilters(new Set(['Sent']))
    else if (status === 'active') setStatusFilters(new Set(['Draft', 'Sent']))
    if (rep) setSearch(rep)
    if (dr && ['mtd', 'qtd', 'ytd'].includes(dr)) setDateRange(dr)
  }, [])

  const fetchOrgAndProposals = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, id, org_role')
      .eq('id', user.id)
      .single()

    if (!profile?.org_id) { setLoading(false); return }

    let proposalsQuery = supabase
      .from('proposals')
      .select('id,proposal_name,company,client_name,client_id,rep_name,rep_email,industry,status,close_date,proposal_value,subtotal_value,total_gross_margin_percent,msrp_total,created_at,updated_at,sent_at,org_id,user_id,collaborator_ids,team_roles,quote_number,archived_at,revision_number,is_current_revision,original_proposal_id,pipeline_stage_id')
      .eq('org_id', profile.org_id)
      .eq('is_current_revision', true)
      .order('created_at', { ascending: false })
    // "Own" includes deals you're on the team for
    if (scope('proposals') === 'own') proposalsQuery = proposalsQuery.or(mineOrTeamFilter(profile.id))

    const [{ data, error }, { data: clientRows }, { data: stageRows }, { data: people }] = await Promise.all([
      proposalsQuery,
      supabase.from('clients').select('id,client_type').eq('org_id', profile.org_id),
      supabase.from('pipeline_stages').select('id, name, probability, position').eq('org_id', profile.org_id).order('position'),
      supabase.from('profiles').select('id, full_name').eq('org_id', profile.org_id).order('full_name'),
    ])
    setTeamPeople(people || [])
    setStages(stageRows || [])

    // Build a quick id→client_type map; safe if client_type column doesn't exist yet
    const clientTypeMap = {}
    for (const c of (clientRows || [])) {
      if (c.id) clientTypeMap[c.id] = c.client_type || 'commercial'
    }

    if (!error) setProposals((data || []).map(p => ({ ...p, _clientType: clientTypeMap[p.client_id] || 'commercial' })))
    setLoading(false)
  }

  const archiveProposal = async (e, id) => {
    e.stopPropagation()
    await supabase.from('proposals').update({ archived_at: new Date().toISOString() }).eq('id', id)
    setProposals(prev => prev.map(p => p.id === id ? { ...p, archived_at: new Date().toISOString() } : p))
  }

  const restoreProposal = async (e, id) => {
    e.stopPropagation()
    await supabase.from('proposals').update({ archived_at: null }).eq('id', id)
    setProposals(prev => prev.map(p => p.id === id ? { ...p, archived_at: null } : p))
  }

  const sixtyDaysAgo = new Date()
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60)

  const getDateStart = () => {
    const now = new Date()
    if (dateRange === 'mtd') return new Date(now.getFullYear(), now.getMonth(), 1)
    if (dateRange === 'qtd') return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
    if (dateRange === 'ytd') return new Date(now.getFullYear(), 0, 1)
    if (dateRange === 'custom' && dateFrom) return new Date(dateFrom)
    return null
  }
  const getDateEnd = () => {
    if (dateRange === 'custom' && dateTo) { const d = new Date(dateTo); d.setHours(23, 59, 59, 999); return d }
    return null
  }

  const filtered = proposals
    .filter(p => showArchived ? !!p.archived_at : !p.archived_at)
    .filter(p => {
      if (showArchived) return true
      const isClosed = p.status === 'Won' || p.status === 'Lost'
      // Only apply the 60-day recency cutoff when not explicitly filtering to Won/Lost
      if (isClosed && !statusFilters.has(p.status)) {
        const refDate = new Date(p.close_date || p.created_at)
        if (refDate < sixtyDaysAgo) return false
      }
      if (statusFilters.size === 0) return true
      return statusFilters.has(p.status)
    })
    .filter(p => {
      const urlClosing = new URLSearchParams(location.search).get('closing') === '30'
      if (closingMonth) return closingThisMonth(p)
      if (closingSoon || urlClosing) {
        if (!p.close_date) return false
        const days = Math.ceil((new Date(p.close_date) - new Date()) / (1000 * 60 * 60 * 24))
        return days <= 30 && days >= 0 && p.status !== 'Won' && p.status !== 'Lost'
      }
      return true
    })
    .filter(p => {
      if (clientTypeFilter === 'all') return true
      return (p._clientType || 'commercial') === clientTypeFilter
    })
    .filter(p => matchTagFilter([...(tagApi.links.proposal[p.id] || []), ...(p.client_id ? (tagApi.links.client[p.client_id] || []) : [])], tagFilter))
    .filter(p => !teamFilter || isOnDeal(p, teamFilter))
    .filter(p => {
      if (!search) return true
      const s = search.toLowerCase()
      return (
        p.proposal_name?.toLowerCase().includes(s) ||
        p.company?.toLowerCase().includes(s) ||
        p.rep_name?.toLowerCase().includes(s) ||
        p.client_name?.toLowerCase().includes(s) ||
        p.quote_number?.toLowerCase().includes(s)
      )
    })
    .filter(p => {
      const start = getDateStart()
      const end = getDateEnd()
      if (!start && !end) return true
      // Sent proposals: filter by sent_at (when actually sent), falling back to created_at
      // Won/Lost: filter by updated_at (when status changed), falling back to created_at
      // Draft: filter by created_at
      const dateField = p.status === 'Sent'
        ? (p.sent_at || p.created_at)
        : (p.status === 'Won' || p.status === 'Lost')
          ? (p.updated_at || p.created_at)
          : p.created_at
      const d = new Date(dateField)
      if (start && d < start) return false
      if (end && d > end) return false
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'close_date') {
        if (!a.close_date) return 1
        if (!b.close_date) return -1
        return new Date(a.close_date) - new Date(b.close_date)
      }
      if (sortBy === 'value') return (b.subtotal_value ?? b.proposal_value ?? 0) - (a.subtotal_value ?? a.proposal_value ?? 0)
      return new Date(b.created_at) - new Date(a.created_at)
    })

  const params = new URLSearchParams(location.search)
  const isClosingFilter = params.get('closing') === '30'

  const totalValue = filtered.reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)
  const wonValue = filtered.filter(p => p.status === 'Won').reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)
  const archivedCount = proposals.filter(p => !!p.archived_at).length
  const monthDeals = proposals.filter(p => !p.archived_at && closingThisMonth(p))
  const monthValue = monthDeals.reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)
  const money = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} />

      <div className="flex-1 p-6 min-w-0">
        <div className="flex flex-wrap gap-3 justify-between items-start mb-6">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">
              {showArchived ? 'Archived Proposals' : 'Proposals'}
            </h2>
            {isClosingFilter && (
              <p className="text-[#C8622A] text-sm mt-1">Showing proposals closing in 30 days</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-fp-muted text-sm">{filtered.length} of {proposals.length}</p>
            {archivedCount > 0 && (
              <button
                onClick={() => setShowArchived(v => !v)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  showArchived ? 'bg-[#C8622A]/20 text-[#C8622A] border border-[#C8622A]/30' : 'bg-fp-card text-fp-muted hover:text-fp-text'
                }`}
              >
                {showArchived ? '← Active' : `Archive (${archivedCount})`}
              </button>
            )}
            {!showArchived && canWrite('proposals') && (
              <button
                onClick={() => { setSelectMode(m => !m); setSelected(new Set()) }}
                className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${selectMode ? 'bg-[#C8622A]/20 text-[#C8622A] border border-[#C8622A]/30' : 'bg-fp-card text-fp-muted hover:text-fp-text'}`}
              >
                {selectMode ? 'Cancel' : 'Select'}
              </button>
            )}
            {!showArchived && (
              <button
                onClick={() => canWrite('proposals') && navigate('/new')}
                disabled={!canWrite('proposals')}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${canWrite('proposals') ? 'bg-fp-brand text-white hover:bg-[#b5571f]' : 'bg-fp-brand/40 text-white/50 cursor-not-allowed'}`}
              >
                + New Proposal
              </button>
            )}
          </div>
        </div>

        {!showArchived && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <div className="bg-fp-card rounded-xl p-4">
              <p className="text-fp-muted text-xs mb-1">Total Value</p>
              <p className="text-fp-text text-xl font-bold">${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div className="bg-fp-card rounded-xl p-4">
              <p className="text-fp-muted text-xs mb-1">Won Value</p>
              <p className="text-green-400 text-xl font-bold">${wonValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div className="bg-fp-card rounded-xl p-4">
              <p className="text-fp-muted text-xs mb-1">Proposals Shown</p>
              <p className="text-fp-text text-xl font-bold">{filtered.length}</p>
            </div>
            <button type="button" onClick={() => setClosingMonth(v => !v)} aria-pressed={closingMonth}
              className={`text-left rounded-xl p-4 transition-colors ${closingMonth ? 'bg-[#C8622A]/15 ring-1 ring-[#C8622A]/50' : 'bg-fp-card hover:bg-fp-hover'}`}>
              <p className="text-fp-muted text-xs mb-1">Closing This Month {closingMonth && <span className="text-[#C8622A]">· filtered</span>}</p>
              <p className="text-fp-text text-xl font-bold">{monthDeals.length} <span className="text-fp-muted text-sm font-semibold">· {money(monthValue)}</span></p>
            </button>
          </div>
        )}

        <div className="space-y-2 mb-4">
          <div className="flex gap-3">
            <input
              type="text"
              placeholder="Search by name, company, rep, quote #..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="flex-1 bg-fp-card text-fp-text border border-fp-border rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]"
            />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="bg-fp-card text-fp-muted border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
            >
              <option value="newest">Newest First</option>
              <option value="close_date">Close Date ↑</option>
              <option value="value">Highest Value</option>
            </select>
            <TagFilter tags={tagApi.tags} value={tagFilter} onChange={setTagFilter} />
            {teamPeople.length > 1 && (
              <select
                id="proposals-team-filter"
                aria-label="Team member"
                value={teamFilter}
                onChange={e => setTeamFilter(e.target.value)}
                className="bg-fp-card text-fp-muted border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand max-w-[11rem]"
              >
                <option value="">Anyone on deal</option>
                {teamPeople.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            )}
          </div>
          {!showArchived && (
            <div className="flex gap-2">
              <div className="flex items-center gap-1 bg-fp-card border border-fp-border rounded-lg px-2 py-1">
                {[['all', 'All'], ['commercial', 'Commercial'], ['residential', 'Residential']].map(([val, label]) => (
                  <button key={val} onClick={() => setClientTypeFilter(val)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${clientTypeFilter === val ? 'bg-fp-brand text-white' : 'text-fp-muted hover:text-fp-text'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative" ref={statusDropdownRef}>
                <button onClick={() => setStatusDropdownOpen(o => !o)}
                  className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm flex items-center gap-2 hover:border-fp-brand transition-colors min-w-[150px] justify-between">
                  <span className="truncate">{closingSoon ? 'Closing Soon' : statusFilters.size === 0 ? 'All Statuses' : statusFilters.size === 1 ? [...statusFilters][0] : `${statusFilters.size} selected`}</span>
                  <span className="text-fp-muted text-xs flex-shrink-0">▾</span>
                </button>
                {statusDropdownOpen && (
                  <div className="absolute right-0 top-full mt-1 z-50 bg-fp-card border border-fp-border rounded-xl shadow-2xl min-w-[180px] py-1 overflow-hidden">
                    {['Draft', 'Sent', 'Won', 'Lost', 'Closing Soon'].map(label => {
                      const isOn = label === 'Closing Soon' ? closingSoon : statusFilters.has(label)
                      return (
                        <label key={label} className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-fp-inset transition-colors">
                          <input type="checkbox" checked={isOn} onChange={() => {
                            if (label === 'Closing Soon') {
                              setClosingSoon(v => !v)
                              if (!closingSoon) setStatusFilters(new Set())
                            } else {
                              setClosingSoon(false)
                              setStatusFilters(prev => {
                                const next = new Set(prev)
                                next.has(label) ? next.delete(label) : next.add(label)
                                return next
                              })
                            }
                          }} className="accent-fp-brand cursor-pointer" />
                          <span className="text-fp-text text-sm">{label}</span>
                        </label>
                      )
                    })}
                    <div className="border-t border-fp-border mt-1 pt-1">
                      <button onClick={() => { setStatusFilters(new Set()); setClosingSoon(false); setStatusDropdownOpen(false) }}
                        className="w-full text-left px-4 py-2 text-xs text-fp-muted hover:text-fp-text transition-colors">
                        Clear (show all)
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="relative" ref={dateDropdownRef}>
                <button onClick={() => setDateDropdownOpen(o => !o)}
                  className={`bg-fp-card text-fp-text border rounded-lg px-3 py-2 text-sm flex items-center gap-2 hover:border-fp-brand transition-colors min-w-[130px] justify-between ${dateRange !== 'all' ? 'border-fp-brand' : 'border-fp-border'}`}>
                  <span className="truncate">{dateRange === 'all' ? 'All Dates' : dateRange === 'mtd' ? 'Month to Date' : dateRange === 'qtd' ? 'Quarter to Date' : dateRange === 'ytd' ? 'Year to Date' : dateFrom || dateTo ? `${dateFrom || '…'} – ${dateTo || '…'}` : 'Custom'}</span>
                  <span className="text-fp-muted text-xs flex-shrink-0">▾</span>
                </button>
                {dateDropdownOpen && (
                  <div className="absolute right-0 top-full mt-1 z-50 bg-fp-card border border-fp-border rounded-xl shadow-2xl min-w-[200px] py-1 overflow-hidden">
                    {[['all', 'All Dates'], ['mtd', 'Month to Date'], ['qtd', 'Quarter to Date'], ['ytd', 'Year to Date']].map(([val, label]) => (
                      <button key={val} onClick={() => { setDateRange(val); setDateFrom(''); setDateTo(''); setDateDropdownOpen(false) }}
                        className={`w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-fp-inset ${dateRange === val ? 'text-fp-brand font-semibold' : 'text-fp-text'}`}>
                        {label}
                      </button>
                    ))}
                    <div className="border-t border-fp-border mt-1 pt-2 px-4 pb-3 space-y-2">
                      <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide">Custom Range</p>
                      <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setDateRange('custom') }}
                        className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-fp-brand" />
                      <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setDateRange('custom') }}
                        className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-fp-brand" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {loading ? (
          <p className="text-fp-muted">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="text-fp-muted">{showArchived ? 'No archived proposals.' : 'No proposals match your search.'}</p>
        ) : (
          <div className="space-y-3">
            {selectMode && (
              <div className="flex items-center gap-3 text-sm">
                <span className="text-fp-muted">Click proposals to select them.</span>
                <button onClick={() => setSelected(new Set(filtered.map(p => p.id)))} className="text-fp-brand font-semibold">Select all {filtered.length} shown</button>
                {selected.size > 0 && <button onClick={() => setSelected(new Set())} className="text-fp-muted hover:text-fp-text">Clear</button>}
              </div>
            )}
            {filtered.map((proposal) => (
              <div
                key={proposal.id}
                onClick={() => {
                  if (!selectMode) return navigate(`/proposal/${proposal.id}`)
                  setSelected(prev => { const n = new Set(prev); n.has(proposal.id) ? n.delete(proposal.id) : n.add(proposal.id); return n })
                }}
                className={`group bg-fp-card rounded-xl p-5 flex justify-between items-center cursor-pointer hover:bg-fp-hover transition-colors ${selectMode && selected.has(proposal.id) ? 'ring-1 ring-fp-brand' : ''}`}
              >
                <div className="flex items-start gap-3">
                {selectMode && (
                  <span className={`mt-1 w-5 h-5 shrink-0 rounded border-2 flex items-center justify-center text-xs ${selected.has(proposal.id) ? 'bg-[#C8622A] border-[#C8622A] text-white' : 'border-fp-border bg-fp-inset'}`} aria-hidden="true">
                    {selected.has(proposal.id) ? '✓' : ''}
                  </span>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-fp-text font-semibold">{proposal.proposal_name}</p>
                    {proposal.quote_number && (
                      <span className="text-fp-muted text-xs font-mono bg-fp-inset px-2 py-0.5 rounded">{proposal.quote_number}</span>
                    )}
                    {proposal.revision_number > 1 && (
                      <span className="text-blue-400 text-xs bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded font-semibold">Rev {proposal.revision_number}</span>
                    )}
                    {proposal.archived_at && (
                      <span className="text-fp-muted text-xs bg-fp-inset px-2 py-0.5 rounded">Archived</span>
                    )}
                  </div>
                  <p className="text-fp-muted text-sm">{proposal.company} · {proposal.rep_name}</p>
                  <p className="text-fp-muted text-xs">{proposal.rep_email}</p>
                  <div className="mt-1"><TagList tags={tagApi.tagsFor('proposal', proposal.id)} inherited={proposal.client_id ? tagApi.tagsFor('client', proposal.client_id) : []} max={4} /></div>
                </div>
                </div>
                <div className="flex items-center gap-4">
                  {(proposal.subtotal_value ?? proposal.proposal_value) > 0 && (
                    <p className="text-fp-text text-sm font-bold">${((proposal.subtotal_value ?? proposal.proposal_value) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                  )}
                  <MarginOrMsrp proposal={proposal} />
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    proposal.status === 'Won' ? 'bg-green-500/20 text-green-400' :
                    proposal.status === 'Sent' ? 'bg-blue-500/20 text-blue-400' :
                    proposal.status === 'Lost' ? 'bg-red-500/20 text-red-400' :
                    'bg-fp-muted/20 text-fp-muted'
                  }`}>
                    {proposal.status}
                  </span>
                  {(() => {
                    const pct = proposal.status === 'Won' || proposal.status === 'Lost' ? null : stageProbability(stageOf(proposal, stages))
                    const cs = closeDateStatus(proposal)
                    return (
                      <div className="text-right min-w-[96px]">
                        <p className="text-fp-muted text-sm">{proposal.close_date || '—'}{pct != null && <span className="text-fp-text font-semibold"> · {pct}%</span>}</p>
                        {cs && <p className={`text-xs ${cs.overdue ? 'text-red-400 font-semibold' : 'text-fp-muted'}`}>{cs.label}</p>}
                      </div>
                    )
                  })()}
                  {proposal.archived_at ? (
                    <button
                      onClick={e => canWrite('proposals') && restoreProposal(e, proposal.id)}
                      disabled={!canWrite('proposals')}
                      className={`opacity-0 group-hover:opacity-100 text-xs transition-all ${canWrite('proposals') ? 'text-fp-muted hover:text-green-400' : 'text-fp-muted/40 cursor-not-allowed'}`}
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      onClick={e => canWrite('proposals') && archiveProposal(e, proposal.id)}
                      disabled={!canWrite('proposals')}
                      className={`opacity-0 group-hover:opacity-100 text-xs transition-all ${canWrite('proposals') ? 'text-fp-muted hover:text-[#C8622A]' : 'text-fp-muted/40 cursor-not-allowed'}`}
                    >
                      Archive
                    </button>
                  )}
                  <span className="text-fp-muted">→</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {selectMode && (
        <BulkTagBar api={tagApi} entity="proposal" noun={selected.size === 1 ? 'proposal' : 'proposals'}
          count={selected.size} ids={[...selected]}
          onClear={() => { setSelectMode(false); setSelected(new Set()) }} />
      )}
    </div>
  )
}
