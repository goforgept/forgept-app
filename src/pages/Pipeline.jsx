import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import PipelineStagesModal from '../components/pipeline/PipelineStagesModal'
import { statusForStage, stageOf, closeDateStatus } from '../lib/pipeline'
import { usePermissions } from '../hooks/usePermissions'
import { useProfile } from '../context/ProfileContext'
import { ensureOrderForWon } from '../lib/wonOrder'
import MarginOrMsrp from '../components/MarginOrMsrp'
import { regionMemberIds } from '../lib/regions'
import { useTags, TagList, TagFilter, matchTagFilter, EMPTY_TAG_FILTER } from '../components/tags/tags'
import { isOnDeal, mineOrTeamFilter } from '../lib/dealTeam'

const DEFAULT_STAGES = [
  { name: 'Lead',                  color: '#8A9AB0', probability: 10,  definition: 'Potential opportunity identified' },
  { name: 'Qualified',             color: '#3b82f6', probability: 20,  definition: 'Valid requirement confirmed' },
  { name: 'Site Assessment',       color: '#6366f1', probability: 40,  definition: 'Site survey/discovery required or underway' },
  { name: 'Design & Engineering',  color: '#a855f7', probability: 50,  definition: 'Solution, SOW and BOM development' },
  { name: 'Quoting',               color: '#C8622A', probability: 60,  definition: 'Pricing/proposal being finalized' },
  { name: 'Quote Submitted',       color: '#f59e0b', probability: 70,  definition: 'Proposal delivered' },
  { name: 'Negotiation / Revision',color: '#ec4899', probability: 80,  definition: 'Customer requests pricing, scope, BOM, or proposal changes' },
  { name: 'Pending Award',         color: '#14b8a6', probability: 90,  definition: 'Final proposal accepted / awaiting funding, PO or contract' },
  { name: 'Won',                   color: '#22c55e', probability: 100, definition: 'PO/contract received' },
  { name: 'Lost',                  color: '#ef4444', probability: 0,   definition: 'Opportunity did not proceed' },
]

export default function Pipeline({ isAdmin, featureProposals = true, featureCRM = false }) {
  const [stages, setStages] = useState([])
  const [proposals, setProposals] = useState([])
  const [clients, setClients] = useState([])
  const [loading, setLoading] = useState(true)
  const [orgId, setOrgId] = useState(null)
  const [dragging, setDragging] = useState(null)
  const [showManageStages, setShowManageStages] = useState(false)
  const [search, setSearch] = useState('')
  const [dateRange, setDateRange] = useState(0)
  const [clientTypeFilter, setClientTypeFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState(EMPTY_TAG_FILTER)
  const [teamFilter, setTeamFilter] = useState('')
  const [teamPeople, setTeamPeople] = useState([])
  const tagApi = useTags(['client', 'proposal'])
  const navigate = useNavigate()
  const { canWrite, scope } = usePermissions()
  const { profile: me } = useProfile()
  const isMfr = me?.organizations?.org_type === 'manufacturer'
  const [regionOnly, setRegionOnly] = useState(false)

  useEffect(() => {
    if (me?.id) fetchData()
  }, [me?.id])

  const fetchData = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, id, org_role')
      .eq('id', user.id)
      .single()

    if (!profile?.org_id) { setLoading(false); return }
    setOrgId(profile.org_id)

    // Check if stages exist, if not create defaults
    const { data: existingStages } = await supabase
      .from('pipeline_stages')
      .select('*')
      .eq('org_id', profile.org_id)
      .order('position')

    let stageData = existingStages || []

    if (stageData.length === 0) {
      const { data: newStages } = await supabase
        .from('pipeline_stages')
        .insert(DEFAULT_STAGES.map((s, i) => ({
          org_id: profile.org_id,
          name: s.name,
          color: s.color,
          probability: s.probability,
          definition: s.definition,
          position: i
        })))
        .select()
      stageData = newStages || []
    }

    let proposalsQuery = supabase.from('proposals').select('*').eq('org_id', profile.org_id).eq('is_current_revision', true).order('created_at', { ascending: false })
    if (scope('pipeline') === 'own') proposalsQuery = proposalsQuery.or(mineOrTeamFilter(profile.id))
    else {
      // Regional managers: deals owned in their region, plus deals they're on the team for
      const regionIds = await regionMemberIds(me)
      if (regionIds) proposalsQuery = proposalsQuery.or(`user_id.in.(${[...regionIds].join(',')}),collaborator_ids.cs.{${profile.id}}`)
      setRegionOnly(!!regionIds)
    }

    const [proposalsRes, clientsRes, peopleRes] = await Promise.all([
      proposalsQuery,
      supabase.from('clients').select('id, company, client_type, first_name, last_name').eq('org_id', profile.org_id),
      supabase.from('profiles').select('id, full_name').eq('org_id', profile.org_id).order('full_name'),
    ])
    setTeamPeople(peopleRes.data || [])

    setStages(stageData)
    setProposals(proposalsRes.data || [])
    setClients(clientsRes.data || [])
    setLoading(false)
  }

  const dateThreshold = dateRange === 0 ? null : new Date(Date.now() - dateRange * 24 * 60 * 60 * 1000).toISOString()

  // A deal's tags = its own tags + its client's tags
  const dealTagIds = (p) => [...(tagApi.links.proposal[p.id] || []), ...(p.client_id ? (tagApi.links.client[p.client_id] || []) : [])]

  const filteredProposals = (dateThreshold
    ? proposals.filter(p => p.created_at >= dateThreshold)
    : proposals
  ).filter(p => matchTagFilter(dealTagIds(p), tagFilter))
    .filter(p => !teamFilter || isOnDeal(p, teamFilter))

  const clientMap = Object.fromEntries((clients || []).map(c => [c.id, c]))

  const getProposalsForStage = (stage) => {
    const q = search.toLowerCase()
    return filteredProposals.filter(p => {
      if (stageOf(p, stages)?.id !== stage.id) return false
      if (clientTypeFilter !== 'all') {
        const client = p.client_id ? clientMap[p.client_id] : null
        const type = client?.client_type || 'commercial'
        if (type !== clientTypeFilter) return false
      }
      if (!q) return true
      return (
        (p.proposal_name || '').toLowerCase().includes(q) ||
        (p.company || '').toLowerCase().includes(q) ||
        (p.rep_name || '').toLowerCase().includes(q)
      )
    })
  }

  const handleDragStart = (e, proposal) => {
    setDragging(proposal)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  const handleDrop = async (e, stage) => {
    e.preventDefault()
    if (!dragging) return

    // Only Won / Lost stages change the status; other stages are labels
    const newStatus = statusForStage(stage, dragging)

    await supabase
      .from('proposals')
      .update({ pipeline_stage_id: stage.id, status: newStatus })
      .eq('id', dragging.id)

    // Manufacturers: Won → an order on the Orders page (never a job)
    if (newStatus === 'Won' && isMfr) {
      const res = await ensureOrderForWon(dragging.id)
      if (res.error) alert(res.error)
    // Integrators: create a job when moving to Won (or fix status if one already exists)
    } else if (newStatus === 'Won') {
      const { data: existingJob } = await supabase
        .from('jobs')
        .select('id, status')
        .eq('proposal_id', dragging.id)
        .maybeSingle()

      if (existingJob) {
        if (existingJob.status === 'Active') {
          await supabase.from('jobs').update({ status: 'Pending' }).eq('id', existingJob.id)
        }
      } else {
        const { data: orgData } = await supabase
          .from('organizations')
          .select('job_counter')
          .eq('id', orgId)
          .single()
        const jobNumber = `JOB-${orgData?.job_counter || 1000}`
        await supabase.from('organizations').update({ job_counter: (orgData?.job_counter || 1000) + 1 }).eq('id', orgId)
        const { error: jobErr } = await supabase.from('jobs').insert({
          org_id: orgId,
          proposal_id: dragging.id,
          client_id: dragging.client_id || null,
          job_number: jobNumber,
          name: dragging.proposal_name,
          status: 'Pending',
        })
        if (jobErr) console.error('Job creation failed:', jobErr.message, jobErr.details, jobErr.hint)
      }
    }

    setDragging(null)
    fetchData()
  }

  const reloadStages = async () => {
    const { data } = await supabase
      .from('pipeline_stages')
      .select('*')
      .eq('org_id', orgId)
      .order('position')
    if (data) setStages(data)
  }

  const totalPipeline = filteredProposals
    .filter(p => p.status !== 'Won' && p.status !== 'Lost')
    .reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)

  const wonPipeline = filteredProposals
    .filter(p => p.status === 'Won')
    .reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} />

      <div className="flex-1 p-6 space-y-6 overflow-hidden">
      {loading ? (
        <div className="flex-1 flex items-center justify-center h-full">
          <p className="text-fp-text">Loading...</p>
        </div>
      ) : (<>
        <div className="flex flex-wrap gap-3 items-start justify-between">
          <div>
            <h2 className="text-fp-text text-2xl font-bold">Pipeline</h2>
            <p className="text-fp-muted text-sm mt-0.5">
              ${totalPipeline.toLocaleString()} active · ${wonPipeline.toLocaleString()} won
            </p>
            {regionOnly && <p className="text-fp-muted text-xs mt-1">Showing your region only</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={dateRange}
              onChange={e => setDateRange(Number(e.target.value))}
              className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
            >
              <option value={30}>Last 30 days</option>
              <option value={60}>Last 60 days</option>
              <option value={90}>Last 90 days</option>
              <option value={180}>Last 180 days</option>
              <option value={365}>Last year</option>
              <option value={0}>All time</option>
            </select>
            <select value={clientTypeFilter} onChange={e => setClientTypeFilter(e.target.value)}
              className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand cursor-pointer">
              <option value="all">All Clients</option>
              <option value="commercial">Commercial</option>
              <option value="residential">Residential</option>
            </select>
            <TagFilter tags={tagApi.tags} value={tagFilter} onChange={setTagFilter} />
            {teamPeople.length > 1 && (
              <select id="pipeline-team-filter" aria-label="Team member" value={teamFilter} onChange={e => setTeamFilter(e.target.value)}
                className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand cursor-pointer max-w-[11rem]">
                <option value="">Anyone on deal</option>
                {teamPeople.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            )}
            <input
              type="text"
              placeholder="Search deals..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm w-full sm:w-48 focus:outline-none focus:border-fp-brand placeholder-fp-muted"
            />
            {canWrite('pipeline') && (
              <button
                onClick={() => setShowManageStages(true)}
                className="bg-fp-card text-fp-muted hover:text-fp-text px-4 py-2 rounded-lg text-sm transition-colors"
              >
                Manage Stages
              </button>
            )}
            <button
              onClick={() => canWrite('pipeline') && navigate('/new')}
              disabled={!canWrite('pipeline')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${canWrite('pipeline') ? 'bg-fp-brand text-white hover:bg-[#b5571f]' : 'bg-fp-brand/40 text-white/50 cursor-not-allowed'}`}
            >
              + New Deal
            </button>
          </div>
        </div>

        {/* Kanban Board */}
        <div className="flex gap-4 overflow-x-auto pb-4" style={{ minHeight: '70vh' }}>
          {stages.map(stage => {
            const stageProposals = getProposalsForStage(stage)
            const stageTotal = stageProposals.reduce((sum, p) => sum + (p.subtotal_value ?? p.proposal_value ?? 0), 0)

            return (
              <div
                key={stage.id}
                className="flex-shrink-0 w-72"
                onDragOver={canWrite('pipeline') ? handleDragOver : undefined}
                onDrop={canWrite('pipeline') ? e => handleDrop(e, stage) : undefined}
              >
                {/* Stage Header */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ background: stage.color }}
                    />
                    <span className="text-fp-text text-sm font-semibold truncate">{stage.name}</span>
                    <span className="bg-fp-inset text-fp-muted text-xs px-1.5 py-0.5 rounded-full flex-shrink-0">
                      {stageProposals.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {stage.probability != null && (
                      <span className="text-fp-muted text-xs font-mono">{stage.probability}%</span>
                    )}
                    {stageTotal > 0 && (
                      <span className="text-fp-muted text-xs">${stageTotal.toLocaleString()}</span>
                    )}
                  </div>
                </div>

                {/* Drop Zone */}
                <div
                  className={`min-h-24 rounded-xl p-2 space-y-2 transition-colors ${
                    dragging ? 'bg-fp-card/80 border border-dashed border-fp-border' : 'bg-fp-card/40'
                  }`}
                >
                  {stageProposals.map(proposal => (
                    <div
                      key={proposal.id}
                      draggable={canWrite('pipeline')}
                      onDragStart={canWrite('pipeline') ? e => handleDragStart(e, proposal) : undefined}
                      onClick={() => navigate(`/proposal/${proposal.id}`)}
                      className="bg-fp-card border border-fp-border rounded-xl p-3 cursor-pointer hover:border-fp-brand/50 transition-colors group"
                    >
                      <p className="text-fp-text text-sm font-medium group-hover:text-[#C8622A] transition-colors leading-tight">
                        {proposal.proposal_name}
                      </p>
                      <p className="text-fp-muted text-xs mt-1">{proposal.company}</p>
                      {(tagApi.links.proposal[proposal.id]?.length || (proposal.client_id && tagApi.links.client[proposal.client_id]?.length)) ? (
                        <div className="mt-1.5">
                          <TagList tags={tagApi.tagsFor('proposal', proposal.id)} inherited={proposal.client_id ? tagApi.tagsFor('client', proposal.client_id) : []} max={3} />
                        </div>
                      ) : null}
                      <div className="flex justify-between items-center mt-2">
                        <div>
                          <span className="text-fp-text text-sm font-bold">
                            ${((proposal.subtotal_value ?? proposal.proposal_value) || 0).toLocaleString()}
                          </span>
                          {!isMfr && proposal.total_gross_margin_percent > 0 && (
                            <p className="text-green-500 text-xs font-semibold leading-tight">
                              +${Math.round(((proposal.subtotal_value ?? proposal.proposal_value) || 0) * proposal.total_gross_margin_percent / 100).toLocaleString()}
                            </p>
                          )}
                        </div>
                        <MarginOrMsrp proposal={proposal} className="text-[#C8622A] text-xs font-semibold" />
                      </div>
                      {proposal.close_date && (() => {
                        const cs = closeDateStatus(proposal)
                        return (
                          <p className={`text-xs mt-1 ${cs?.overdue ? 'text-red-400 font-semibold' : 'text-fp-muted'}`}>
                            Close: {proposal.close_date}{cs ? ` · ${cs.overdue ? 'past due' : cs.label.replace('Closes ', '')}` : ''}
                          </p>
                        )
                      })()}
                      {proposal.rep_name && (
                        <p className="text-fp-muted text-xs mt-0.5">{proposal.rep_name}</p>
                      )}
                    </div>
                  ))}

                  {stageProposals.length === 0 && (
                    <div className="flex items-center justify-center h-16">
                      <p className="text-fp-muted text-xs">Drop deals here</p>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </>)}
      </div>

      {showManageStages && (
        <PipelineStagesModal
          stages={stages}
          orgId={orgId}
          onClose={() => setShowManageStages(false)}
          onSaved={reloadStages}
        />
      )}
    </div>
  )
}