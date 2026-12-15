import { useEffect, useState, useMemo } from 'react'
import { stageOf } from '../lib/pipeline'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import { regionMemberIds } from '../lib/regions'

const pval = p => p.subtotal_value ?? p.proposal_value ?? 0

export default function Forecast({ isAdmin, featureProposals = true, featureCRM = false }) {
  const { profile } = useProfile()
  const isMfr = profile?.organizations?.org_type === 'manufacturer'
  const { scope } = usePermissions()
  const [proposals, setProposals] = useState([])
  const [stages, setStages] = useState([])
  const [loading, setLoading] = useState(true)
  const [dayRange, setDayRange] = useState(90)
  const [regionOnly, setRegionOnly] = useState(false)
  const navigate = useNavigate()

  useEffect(() => { if (profile?.org_id) fetchData() }, [profile?.org_id])

  const fetchData = async () => {
    if (!profile?.org_id) { setLoading(false); return }
    let proposalsQuery = supabase.from('proposals').select('*').eq('org_id', profile.org_id).eq('is_current_revision', true).is('archived_at', null).order('created_at', { ascending: false })
    if (scope('pipeline') === 'own') proposalsQuery = proposalsQuery.eq('user_id', profile.id)
    else {
      // Regional managers: only deals owned by people in their region
      const regionIds = await regionMemberIds(profile)
      if (regionIds) proposalsQuery = proposalsQuery.in('user_id', [...regionIds])
      setRegionOnly(!!regionIds)
    }

    const [proposalsRes, stagesRes] = await Promise.all([
      proposalsQuery,
      supabase.from('pipeline_stages').select('*').eq('org_id', profile.org_id).order('position')
    ])
    setProposals(proposalsRes.data || [])
    setStages(stagesRes.data || [])
    setLoading(false)
  }

  const fmt = (num) => num?.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) ?? '0'
  const ytdStart = `${new Date().getFullYear()}-01-01`

  // Active-only proposals filtered by close date window.
  // Won/Lost are historical — they live in their own stat cards and never change with the filter.
  const filteredProposals = useMemo(() => {
    const active = proposals.filter(p => p.status !== 'Won' && p.status !== 'Lost')
    if (dayRange === 'all') return active
    const cutoff = new Date(Date.now() + dayRange * 86400000)
    return active.filter(p => {
      if (!p.close_date) return true  // undated deals are always in the active pipeline
      return new Date(p.close_date) <= cutoff
    })
  }, [proposals, dayRange])

  const monthlyWon = useMemo(() => {
    const months = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date()
      d.setMonth(d.getMonth() - i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
      // Use updated_at to bucket won proposals by when they were actually closed
      const won = proposals.filter(p => p.status === 'Won' && (p.updated_at || p.created_at)?.startsWith(key)).reduce((sum, p) => sum + pval(p), 0)
      const total = proposals.filter(p => p.created_at?.startsWith(key)).reduce((sum, p) => sum + pval(p), 0)
      months.push({ key, label, won, total })
    }
    return months
  }, [proposals])

  const stageBreakdown = useMemo(() => {
    return stages.map(stage => {
      const stageProposals = filteredProposals.filter(p => {
        return stageOf(p, stages)?.id === stage.id
      })
      const value = stageProposals.reduce((sum, p) => sum + pval(p), 0)
      const prob = stage.probability ?? (stage.name === 'Won' ? 100 : stage.name === 'Lost' ? 0 : 40)
      return { ...stage, count: stageProposals.length, value, prob }
    }).filter(s => s.count > 0)
  }, [filteredProposals, stages])

  const weightedPipeline = useMemo(() => {
    return stageBreakdown.reduce((sum, stage) => sum + (stage.value * stage.prob / 100), 0)
  }, [stageBreakdown])

  const closingThisMonth = useMemo(() => {
    const now = new Date()
    const end = dayRange === 'all' ? new Date('2099-01-01') : new Date(Date.now() + dayRange * 86400000)
    return proposals.filter(p => {
      if (!p.close_date || p.status === 'Won' || p.status === 'Lost') return false
      const close = new Date(p.close_date)
      return close >= now && close <= end
    }).sort((a, b) => new Date(a.close_date) - new Date(b.close_date))
  }, [proposals, dayRange])

  const closeRateByMonth = useMemo(() => {
    return monthlyWon.map(m => {
      const total = proposals.filter(p => p.created_at?.startsWith(m.key)).length
      // Use updated_at for won to match when the deal was actually closed
      const won = proposals.filter(p => p.status === 'Won' && (p.updated_at || p.created_at)?.startsWith(m.key)).length
      return { ...m, rate: total > 0 ? Math.round((won / total) * 100) : 0, total }
    })
  }, [monthlyWon, proposals])

  const repForecast = useMemo(() => {
    const repMap = Object.create(null)
    // Active pipeline from filtered window
    filteredProposals.forEach(p => {
      const rep = p.rep_name || 'Unknown'
      if (!repMap[rep]) repMap[rep] = { name: rep, pipeline: 0, won: 0, count: 0 }
      repMap[rep].pipeline += pval(p)
      repMap[rep].count += 1
    })
    // YTD won — bucketed by updated_at so it reflects when the deal was closed
    proposals.filter(p => p.status === 'Won' && (p.updated_at || p.created_at) >= ytdStart).forEach(p => {
      const rep = p.rep_name || 'Unknown'
      if (!repMap[rep]) repMap[rep] = { name: rep, pipeline: 0, won: 0, count: 0 }
      repMap[rep].won += pval(p)
    })
    return Object.values(repMap).sort((a, b) => b.pipeline - a.pipeline)
  }, [filteredProposals, proposals, ytdStart])

  const totalActivePipeline = filteredProposals.reduce((sum, p) => sum + pval(p), 0)
  const totalWon = proposals.filter(p => p.status === 'Won' && (p.updated_at || p.created_at) >= ytdStart).reduce((sum, p) => sum + pval(p), 0)
  const totalWonCount = proposals.filter(p => p.status === 'Won' && (p.updated_at || p.created_at) >= ytdStart).length
  const maxMonthlyValue = Math.max(...monthlyWon.map(m => m.total), 1)
  const maxStageValue = Math.max(...stageBreakdown.map(s => s.value), 1)

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} />

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-fp-text">Loading...</p>
        </div>
      ) : (
      <div className="flex-1 p-6 space-y-6 min-w-0">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">Forecast</h2>
            <p className="text-fp-muted text-sm mt-0.5">Revenue pipeline and close projections</p>
            {regionOnly && <p className="text-fp-muted text-xs mt-1">Showing your region only</p>}
          </div>
          <select value={dayRange} onChange={e => setDayRange(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="bg-fp-card border border-fp-border text-fp-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-fp-brand cursor-pointer">
            <option value={30}>Next 30 days</option>
            <option value={60}>Next 60 days</option>
            <option value={90}>Next 90 days</option>
            <option value={180}>Next 180 days</option>
            <option value="all">All Time</option>
          </select>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Active Pipeline</p>
            <p className="text-fp-text text-2xl font-bold">${fmt(totalActivePipeline)}</p>
            <p className="text-fp-muted text-xs mt-1">{filteredProposals.length} open deals</p>
          </div>
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Weighted Forecast</p>
            <p className="text-[#C8622A] text-2xl font-bold">${fmt(weightedPipeline)}</p>
            <p className="text-fp-muted text-xs mt-1">probability-adjusted</p>
          </div>
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Won YTD</p>
            <p className="text-green-400 text-2xl font-bold">${fmt(totalWon)}</p>
            <p className="text-fp-muted text-xs mt-1">{totalWonCount} deals closed</p>
          </div>
          <div className="bg-fp-card rounded-xl p-5">
            <p className="text-fp-muted text-xs mb-1">Closing {dayRange === 'all' ? 'Upcoming' : `in ${dayRange}d`}</p>
            <p className="text-[#C8622A] text-2xl font-bold">{closingThisMonth.length}</p>
            <p className="text-fp-muted text-xs mt-1">${fmt(closingThisMonth.reduce((s, p) => s + pval(p), 0))} at stake</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6">
          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold text-lg mb-6">Monthly Pipeline — Last 6 Months</h3>
            <div className="space-y-3">
              {monthlyWon.map(m => (
                <div key={m.key}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-fp-muted text-xs">{m.label}</span>
                    <div className="flex gap-4">
                      <span className="text-green-400 text-xs font-semibold">${fmt(m.won)} won</span>
                      <span className="text-fp-muted text-xs">${fmt(m.total)} total</span>
                    </div>
                  </div>
                  <div className="h-6 bg-fp-inset rounded-lg overflow-hidden relative">
                    <div className="absolute inset-y-0 left-0 bg-fp-inset rounded-lg transition-all duration-500" style={{ width: `${(m.total / maxMonthlyValue) * 100}%` }} />
                    <div className="absolute inset-y-0 left-0 bg-green-500/70 rounded-lg transition-all duration-500" style={{ width: `${(m.won / maxMonthlyValue) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold text-lg mb-6">Pipeline by Stage</h3>
            {stageBreakdown.length === 0 ? (
              <p className="text-fp-muted text-sm">No pipeline data yet. Add deals to the Pipeline board.</p>
            ) : (
              <div className="space-y-3">
                {stageBreakdown.map(stage => (
                  <div key={stage.id}>
                    <div className="flex justify-between items-center mb-1">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full" style={{ background: stage.color }} />
                        <span className="text-fp-text text-xs font-medium">{stage.name}</span>
                        <span className="text-fp-muted text-xs">({stage.count})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-fp-muted text-xs">{stage.prob}% prob</span>
                        <span className="text-fp-text text-xs font-semibold">${fmt(stage.value)}</span>
                      </div>
                    </div>
                    <div className="h-5 bg-fp-inset rounded-lg overflow-hidden">
                      <div className="h-full rounded-lg transition-all duration-500" style={{ width: `${(stage.value / maxStageValue) * 100}%`, background: stage.color }} />
                    </div>
                  </div>
                ))}
                <div className="border-t border-fp-border pt-3 mt-3">
                  <div className="flex justify-between items-center">
                    <span className="text-fp-muted text-sm">Weighted Total</span>
                    <span className="text-[#C8622A] text-sm font-bold">${fmt(weightedPipeline)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6">
          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold text-lg mb-6">Close Rate — Last 6 Months</h3>
            <div className="space-y-3">
              {closeRateByMonth.map(m => (
                <div key={m.key}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-fp-muted text-xs">{m.label}</span>
                    <div className="flex gap-4">
                      <span className="text-fp-muted text-xs">{m.total} proposals</span>
                      <span className="text-[#C8622A] text-xs font-semibold">{m.rate}%</span>
                    </div>
                  </div>
                  <div className="h-5 bg-fp-inset rounded-lg overflow-hidden">
                    <div className="h-full bg-[#C8622A]/70 rounded-lg transition-all duration-500" style={{ width: `${m.rate}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold text-lg mb-4">Rep Forecast</h3>
            {repForecast.length === 0 ? (
              <p className="text-fp-muted text-sm">No data yet.</p>
            ) : (
              <div className="space-y-3">
                {repForecast.map((rep, i) => (
                  <div key={rep.name} onClick={() => navigate(`/proposals?rep=${encodeURIComponent(rep.name)}`)}
                    className="flex justify-between items-center bg-fp-inset rounded-lg p-3 cursor-pointer hover:bg-fp-inset transition-colors">
                    <div className="flex items-center gap-3">
                      <span className={`text-sm font-bold w-5 ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-fp-muted' : i === 2 ? 'text-orange-400' : 'text-fp-muted'}`}>#{i + 1}</span>
                      <div>
                        <p className="text-fp-text text-sm font-medium">{rep.name}</p>
                        <p className="text-fp-muted text-xs">{rep.count} active deals</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-fp-text text-sm font-bold">${fmt(rep.pipeline)}</p>
                      <p className="text-green-400 text-xs">${fmt(rep.won)} won</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {closingThisMonth.length > 0 && (
          <div className="bg-fp-card rounded-xl p-6">
            <h3 className="text-fp-text font-bold text-lg mb-4">
              {dayRange === 'all' ? 'Upcoming Closes' : `Closing in Next ${dayRange} Days`}
              <span className="ml-2 text-sm font-normal text-fp-muted">— ${fmt(closingThisMonth.reduce((s, p) => s + pval(p), 0))} at stake</span>
            </h3>
            <div className="space-y-2">
              {closingThisMonth.map(p => {
                const days = Math.ceil((new Date(p.close_date) - new Date()) / (1000 * 60 * 60 * 24))
                return (
                  <div key={p.id} onClick={() => navigate(`/proposal/${p.id}`)}
                    className="flex justify-between items-center bg-fp-inset rounded-lg p-4 cursor-pointer hover:bg-fp-inset transition-colors group">
                    <div>
                      <p className="text-fp-text text-sm font-medium group-hover:text-[#C8622A] transition-colors">{p.proposal_name}</p>
                      <p className="text-fp-muted text-xs mt-0.5">{p.rep_name} · {p.company}</p>
                    </div>
                    <div className="flex items-center gap-6">
                      {isMfr ? (Number(p.msrp_total) > 0 && (
                        <div className="text-right">
                          <p className="text-fp-muted text-xs">MSRP</p>
                          <p className="text-fp-muted text-sm tabular-nums">${Math.round(Number(p.msrp_total)).toLocaleString()}</p>
                        </div>
                      )) : p.total_gross_margin_percent && (
                        <div className="text-right">
                          <p className="text-fp-muted text-xs">Margin</p>
                          <p className="text-[#C8622A] text-sm font-semibold">{p.total_gross_margin_percent.toFixed(1)}%</p>
                        </div>
                      )}
                      <div className="text-right">
                        <p className="text-fp-muted text-xs">{isMfr ? 'Net' : 'Value'}</p>
                        <p className="text-fp-text text-sm font-bold">${fmt(pval(p))}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-fp-muted text-xs">Closes</p>
                        <p className={`text-sm font-bold ${days <= 7 ? 'text-red-400' : 'text-[#C8622A]'}`}>
                          {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days}d`}
                        </p>
                      </div>
                      <span className="px-3 py-1 rounded-full text-xs font-semibold bg-fp-muted/20 text-fp-muted">{p.status}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  )
}