// The dashboard page: greeting, today summary, tabs, and a 12-column grid of widgets.
// Rep, admin, sales manager and PM dashboards are all this page with a different default layout.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Sidebar from '../components/Sidebar'
import { supabase } from '../supabase'
import { indexGoals, monthTarget, rangeTarget, yearValue } from '../lib/goals'
import { DashContext } from './context'
import { useDashboardData } from './data'
import { WIDGETS, sourcesFor } from './registry'
import { defaultLayout, normalize, fromLegacy } from './layouts'
import { Greeting, TodayStrip } from './Greeting'
import { CustomizePanel } from './CustomizePanel'
import { WidgetEditor } from './custom/WidgetEditor'
import { Skeleton } from './ui'
import { WidgetGrid, TabBar } from './EditableGrid'
import { PERIODS, PERIOD_SHORT, normalizePeriod, splitByPeriod } from './util'

const readLS = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const writeLS = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

/**
 * dashKey: 'rep' | 'team' (which saved layout to use)
 * scope: 'mine' | 'team' (whose proposals)
 * role: 'rep' | 'admin' | 'pm' (which default layout)
 */
export default function DashboardPage({ profile, dashKey, scope, role, sidebarProps, canSetTargets = false, canSeeOps = false, regionScoped = false, initialTab = null }) {
  const navigate = useNavigate()
  const orgType = profile?.organizations?.org_type || sessionStorage.getItem('orgType') || 'integrator'
  const env = useMemo(() => ({ isTeam: scope === 'team', isManufacturer: orgType === 'manufacturer', canSeeOps: canSeeOps && orgType !== 'manufacturer' }), [scope, orgType, canSeeOps])

  // ── Layout: saved per person, else the role default (carrying over old on/off switches) ──
  const [layout, setLayout] = useState(null)
  const [allSaved, setAllSaved] = useState({})
  const [hasLayoutColumn, setHasLayoutColumn] = useState(true)
  const [activeTab, setActiveTabState] = useState(null)
  const [showCustomize, setShowCustomize] = useState(false) // false | 'tabs' | 'add'
  const [editItem, setEditItem] = useState(null) // layout item being adjusted from the grid
  const [editing, setEditing] = useState(false)
  const [saveState, setSaveState] = useState('idle')
  const saveTimer = useRef(null)

  useEffect(() => {
    if (!profile?.id) return
    let cancelled = false
    ;(async () => {
      let row = null, hasCol = true
      const r1 = await supabase.from('profiles').select('dashboard_layout, dashboard_widgets, dashboard_widgets_admin').eq('id', profile.id).single()
      if (r1.error) {
        hasCol = false
        const r2 = await supabase.from('profiles').select('dashboard_widgets, dashboard_widgets_admin').eq('id', profile.id).single()
        row = r2.data || {}
      } else row = r1.data || {}
      if (cancelled) return
      const saved = row.dashboard_layout && typeof row.dashboard_layout === 'object' ? row.dashboard_layout : {}
      let lay
      if (saved[dashKey]) lay = normalize(saved[dashKey], env)
      else {
        const local = (() => { try { return JSON.parse(readLS(`dashLayout:${dashKey}`) || 'null') } catch { return null } })()
        if (local && !hasCol) lay = normalize(local, env)
        else {
          lay = fromLegacy(defaultLayout(role, env), dashKey === 'rep' ? row.dashboard_widgets : row.dashboard_widgets_admin, dashKey)
          lay.period = normalizePeriod(readLS(dashKey === 'rep' ? 'dashboard_period' : 'adminDashboardPeriod') || 'all')
        }
      }
      lay.period = normalizePeriod(lay.period)
      setHasLayoutColumn(hasCol)
      setAllSaved(saved)
      setLayout(lay)
      const remembered = readLS(`dashTab:${dashKey}`)
      const legacyMode = readLS('dashboardMode') === 'pm' ? 'ops' : null
      const want = initialTab || remembered || legacyMode
      setActiveTabState(lay.tabs.some(t => t.id === want) ? want : lay.tabs[0].id)
    })()
    return () => { cancelled = true }
  }, [profile?.id, dashKey, role, env, initialTab])

  const setActiveTab = (id) => { setActiveTabState(id); writeLS(`dashTab:${dashKey}`, id) }

  const persist = useCallback((next) => {
    clearTimeout(saveTimer.current)
    setSaveState('saving')
    saveTimer.current = setTimeout(async () => {
      writeLS(`dashLayout:${dashKey}`, JSON.stringify(next))
      if (!hasLayoutColumn) { setSaveState('error'); return }
      const merged = { ...allSaved, [dashKey]: next }
      const { error } = await supabase.from('profiles').update({ dashboard_layout: merged }).eq('id', profile.id)
      if (error) { console.error('dashboard layout save:', error.message); setSaveState('error') }
      else { setAllSaved(merged); setSaveState('saved') }
    }, 500)
  }, [allSaved, dashKey, hasLayoutColumn, profile?.id])

  const updateLayout = (next) => { setLayout(next); persist(next) }
  const resetLayout = () => {
    const d = defaultLayout(role, env)
    d.period = layout?.period || 'all'
    updateLayout(d)
    setActiveTab(d.tabs[0].id)
  }

  // ── Data ──
  // Sources the widget builder asked for while previewing (e.g. service tickets)
  const [extraNeeds, setExtraNeeds] = useState([])
  const requestSources = useCallback((keys) => setExtraNeeds(prev => keys.every(k => prev.includes(k)) ? prev : [...new Set([...prev, ...keys])]), [])
  const needs = useMemo(() => layout ? [...new Set([...sourcesFor(layout.tabs), ...extraNeeds, 'tasks', 'goals'])] : [], [layout, extraNeeds])
  const { data, loading, patchProposal } = useDashboardData({ profile, scope, needs: layout ? needs : [], regionScoped })

  const period = layout?.period || 'all'
  const setPeriod = (p) => updateLayout({ ...layout, period: p })

  // ── Derived values every widget can use (built per period; a widget can have its own) ──
  const makeCtx = useCallback((period) => {
    const proposals = data.proposals || []
    const split = splitByPeriod(proposals, period)
    const gIdx = indexGoals(data.goals || [])
    const now = new Date(), y = now.getFullYear(), m = now.getMonth()
    const isTeam = scope === 'team'
    // Deactivated people's targets don't count toward the team's
    const people = (data.profiles || []).filter(p => !p.deactivated_at).map(p => p.id)

    // Company target if one is set, else the sum of the people in view
    const sumOrCompany = (fn) => {
      if (!isTeam) return fn(profile?.id)
      const company = fn(null)
      if (company != null && !data.regionScoped) return company
      const parts = people.map(fn).filter(v => v != null)
      return parts.length ? parts.reduce((a, b) => a + b, 0) : null
    }
    const periodTarget = (metric) => {
      const span = period === 'mtd' ? [m, 1] : period === 'qtd' ? [Math.floor(m / 3) * 3, 3] : period === 'ytd' ? [0, 12] : null
      if (!span) return null
      return sumOrCompany(pid => rangeTarget(gIdx, pid, metric, y, span[0], span[1]))
    }
    const monthTargets = {
      revenue: sumOrCompany(pid => monthTarget(gIdx, pid, 'revenue_won', y, m)),
      deals: sumOrCompany(pid => monthTarget(gIdx, pid, 'deals_won', y, m)),
    }
    const dateRange = ['mtd', 'qtd', 'ytd'].includes(period) ? `&dateRange=${period}` : ''
    return {
      data, loading, scope, isTeam, period, periodShort: PERIOD_SHORT[period], profile, split, orgType,
      canSetTargets, go: navigate, patchProposal, requestSources,
      proposalsUrl: (status) => `/proposals?status=${status}${dateRange}`,
      periodTarget, monthTargets,
      personMonthTarget: (pid, metric) => monthTarget(gIdx, pid, metric, y, m),
      marginGoal: yearValue(gIdx, isTeam ? null : profile?.id, 'gross_margin_pct', y),
      markAsSent: async (id) => {
        const sent_at = new Date().toISOString()
        const { error } = await supabase.from('proposals').update({ status: 'Sent', sent_at }).eq('id', id)
        if (!error) patchProposal(id, { status: 'Sent', sent_at })
      },
    }
  }, [data, loading, scope, profile, orgType, canSetTargets, navigate, patchProposal, requestSources])

  const ctx = useMemo(() => {
    const cache = new Map()
    const forPeriod = (p) => {
      if (!cache.has(p)) cache.set(p, { ...makeCtx(p), forPeriod })
      return cache.get(p)
    }
    return forPeriod(period)
  }, [makeCtx, period])

  const tab = layout?.tabs.find(t => t.id === activeTab) || layout?.tabs[0]
  const setTabWidgets = (widgets) => updateLayout({ ...layout, tabs: layout.tabs.map(t => t.id === tab.id ? { ...t, widgets } : t) })
  const firstName = (profile?.full_name || '').trim().split(/\s+/)[0]

  return (
    <div className="flex h-screen bg-fp-bg">
      <Sidebar {...sidebarProps} />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <DashContext.Provider value={ctx}>
          <div className="max-w-[1480px] mx-auto px-4 md:px-6 py-6 flex flex-col gap-5">
            <Greeting name={firstName} actions={<>
              <label htmlFor="dash-period" className="sr-only">Period</label>
              <select id="dash-period" value={period} onChange={e => setPeriod(e.target.value)} disabled={!layout}
                className="h-10 bg-fp-card border border-fp-border text-fp-text text-sm font-medium rounded-xl px-3 focus:outline-none focus:border-fp-brand cursor-pointer">
                {Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button onClick={() => setEditing(e => !e)} disabled={!layout} aria-pressed={editing}
                className="h-10 inline-flex items-center gap-2 px-4 rounded-xl border border-fp-border text-fp-text text-sm font-semibold hover:bg-fp-hover transition-colors">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></svg>
                {editing ? 'Done' : 'Customize'}
              </button>
              {role !== 'pm' && (
                <button onClick={() => navigate('/new')} className="h-10 px-4 rounded-xl bg-fp-brand text-white text-sm font-semibold hover:opacity-90">+ New proposal</button>
              )}
            </>} />

            {data.regionScoped && <p className="text-fp-muted text-xs -mt-3">Showing your region only</p>}

            <TodayStrip />

            {editing && layout && (
              <div className="sticky top-0 z-20 -mx-4 md:-mx-6 px-4 md:px-6 py-3 bg-fp-bg/95 backdrop-blur border-b border-fp-border flex flex-wrap items-center gap-3">
                <p className="flex-1 min-w-[220px] text-fp-text text-sm"><strong className="font-semibold">Editing layout.</strong> <span className="text-fp-muted">Drag cards or tabs to move them. Drag a card's right edge to resize it.</span></p>
                <span className="text-fp-muted text-xs">{saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Saved on this device only' : ''}</span>
                <button onClick={() => setShowCustomize('add')} className="h-9 px-3 rounded-lg bg-fp-brand/10 border border-fp-brand/50 text-fp-brand text-sm font-semibold hover:bg-fp-brand hover:text-white">+ Add widgets</button>
                <button onClick={() => setShowCustomize('tabs')} className="h-9 px-3 rounded-lg border border-fp-border text-fp-text text-sm font-semibold hover:bg-fp-hover">Tabs &amp; period</button>
                <button onClick={() => setEditing(false)} className="h-9 px-4 rounded-lg bg-fp-brand text-white text-sm font-semibold hover:opacity-90">Done</button>
              </div>
            )}

            {layout && (
              <TabBar tabs={layout.tabs} activeId={tab?.id} onSelect={setActiveTab} editing={editing}
                onReorder={(tabs) => updateLayout({ ...layout, tabs })} />
            )}

            {!layout || loading ? (
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-12"><Skeleton h={96} /></div>
                <div className="col-span-12 xl:col-span-8"><Skeleton h={280} /></div>
                <div className="col-span-12 xl:col-span-4"><Skeleton h={280} /></div>
                <div className="col-span-12 xl:col-span-6"><Skeleton h={220} /></div>
                <div className="col-span-12 xl:col-span-6"><Skeleton h={220} /></div>
              </div>
            ) : tab.widgets.length === 0 ? (
              <div className="bg-fp-card border border-dashed border-fp-border rounded-2xl p-10 text-center">
                <p className="text-fp-text font-semibold">This tab is empty</p>
                <p className="text-fp-muted text-sm mt-1">Add widgets from the library to build it out.</p>
                <button onClick={() => setShowCustomize('add')} className="mt-4 h-9 px-4 rounded-lg bg-fp-brand text-white text-sm font-semibold">Add widgets</button>
              </div>
            ) : (
              <WidgetGrid widgets={tab.widgets} editing={editing}
                onChange={setTabWidgets} onEdit={setEditItem} onAdd={() => setShowCustomize('add')} />
            )}
          </div>
        </DashContext.Provider>
      </main>

      {showCustomize && layout && (
        <DashContext.Provider value={ctx}>
          <CustomizePanel layout={layout} activeTab={tab?.id} setActiveTab={setActiveTab} env={env} openLibrary={showCustomize === 'add'}
            onChange={updateLayout} onReset={resetLayout} onClose={() => setShowCustomize(false)} saveState={saveState} />
        </DashContext.Provider>
      )}

      {editItem && layout && (
        <DashContext.Provider value={ctx}>
          <WidgetEditor item={editItem} env={env} onCancel={() => setEditItem(null)}
            onSave={(next) => { setTabWidgets(tab.widgets.map(x => x.i === next.i ? next : x)); setEditItem(null) }} />
        </DashContext.Provider>
      )}
    </div>
  )
}
