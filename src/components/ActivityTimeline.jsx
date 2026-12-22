import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import ActivityComposer from './activity/ActivityComposer'
import ActivityIcon from './activity/ActivityIcon'
import {
  OUTCOMES, familyOf, typeMeta, isSystem, whenOf, initials,
  timeOf, dayLabel, outcomeLabel, splitText, joinText, toLocalInput, ymd, toDate,
} from './activity/activityTypes'

const SELECT = '*, profiles(full_name), proposals(proposal_name), client_contacts(full_name)'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'call', label: 'Calls' },
  { key: 'email', label: 'Emails' },
  { key: 'meeting', label: 'Meetings' },
  { key: 'note', label: 'Notes' },
  { key: 'system', label: 'Updates' },
]

const matches = (a, filter) => {
  if (filter === 'all') return true
  if (filter === 'system') return isSystem(a)
  return !isSystem(a) && familyOf(a.type) === filter
}

export default function ActivityTimeline({ clientId, proposalId, orgId, userId, isAdmin = false, contacts = [], proposals = [], refreshKey = 0 }) {
  const [activities, setActivities] = useState([])
  const [tasks, setTasks] = useState([])
  const [names, setNames] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState('all')
  const [notice, setNotice] = useState('')

  const proposalIds = useMemo(() => (proposals || []).map(p => p.id), [proposals])

  const load = async () => {
    if (!clientId && !proposalId) { setLoading(false); return }
    setLoadError('')

    // Client page: everything on the client, plus anything logged against its proposals.
    // Proposal page: everything on that proposal.
    let actQ = supabase.from('activities').select(SELECT).order('created_at', { ascending: false }).limit(500)
    let taskQ = supabase.from('tasks')
      .select('id, title, due_date, assigned_to, profiles!tasks_assigned_to_fkey(full_name)')
      .eq('completed', false)
      .order('due_date', { ascending: true, nullsFirst: false })
      .limit(6)

    if (proposalId) {
      actQ = actQ.eq('proposal_id', proposalId)
      taskQ = taskQ.eq('proposal_id', proposalId)
    } else {
      const or = proposalIds.length ? `client_id.eq.${clientId},proposal_id.in.(${proposalIds.join(',')})` : `client_id.eq.${clientId}`
      actQ = actQ.or(or)
      taskQ = taskQ.or(or)
    }

    const [{ data: acts, error: actErr }, { data: tks }] = await Promise.all([actQ, taskQ])
    if (actErr) setLoadError('Couldn’t load activity. Refresh to try again.')
    const sorted = (acts || []).slice().sort((a, b) => whenOf(b) - whenOf(a))
    setActivities(sorted)
    // Names for "logged by" / "edited by" (not linked as relationships, so look them up)
    const known = new Set(sorted.map(a => a.user_id))
    const ids = [...new Set(sorted.flatMap(a => [a.created_by, a.edited_by]).filter(id => id && !known.has(id)))]
    const map = {}
    sorted.forEach(a => { if (a.user_id && a.profiles?.full_name) map[a.user_id] = a.profiles.full_name })
    if (ids.length) {
      const { data: ppl } = await supabase.from('profiles').select('id, full_name').in('id', ids)
      ;(ppl || []).forEach(p => { map[p.id] = p.full_name })
    }
    setNames(map)
    setTasks(tks || [])
    setLoading(false)
  }

  const proposalKey = proposalIds.join(',')
  useEffect(() => { load() }, [clientId, proposalId, refreshKey, proposalKey])

  const onSaved = ({ followUpFailed } = {}) => {
    setNotice(followUpFailed ? 'Activity logged, but the follow-up task couldn’t be created. Add it from Tasks.' : '')
    load()
  }

  const completeTask = async (task) => {
    setTasks(ts => ts.filter(t => t.id !== task.id))
    const { error } = await supabase.from('tasks').update({ completed: true, completed_at: new Date().toISOString() }).eq('id', task.id)
    if (error) { setNotice('Couldn’t complete that task. Try again from Tasks.'); load() }
  }

  const counts = useMemo(() => {
    const c = {}
    FILTERS.forEach(f => { c[f.key] = activities.filter(a => matches(a, f.key)).length })
    return c
  }, [activities])

  // Group visible entries by day, then fold long runs of automatic updates
  const groups = useMemo(() => {
    const visible = activities.filter(a => matches(a, filter))
    const byDay = []
    visible.forEach(a => {
      const label = dayLabel(whenOf(a))
      const last = byDay[byDay.length - 1]
      if (last && last.label === label) last.items.push(a)
      else byDay.push({ label, items: [a] })
    })
    return byDay
  }, [activities, filter])

  return (
    <div className="bg-fp-card rounded-xl p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-fp-text font-bold text-lg">Activity</h3>
      </div>

      <ActivityComposer
        orgId={orgId}
        userId={userId}
        clientId={clientId}
        proposalId={proposalId}
        contacts={contacts}
        proposals={proposals}
        onSaved={onSaved}
      />

      {notice && <p className="text-amber-600 text-xs" role="status">{notice}</p>}

      {tasks.length > 0 && <Upcoming tasks={tasks} onComplete={completeTask} />}

      <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
        {FILTERS.map(f => (
          (f.key === 'all' || counts[f.key] > 0) && (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                filter === f.key ? 'bg-fp-text text-fp-card' : 'bg-fp-inset text-fp-muted hover:text-fp-text'
              }`}
            >
              {f.label} <span className="opacity-60 tabular-nums">{counts[f.key]}</span>
            </button>
          )
        ))}
      </div>

      {loading ? (
        <p className="text-fp-muted text-sm">Loading…</p>
      ) : loadError ? (
        <p className="text-red-500 text-sm">{loadError}</p>
      ) : groups.length === 0 ? (
        <div className="text-center py-8">
          <p className="text-fp-text text-sm font-medium">{filter === 'all' ? 'No activity yet' : 'Nothing here yet'}</p>
          <p className="text-fp-muted text-xs mt-1">Log a call, email, meeting or note above to start the history.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map(g => (
            <DayGroup key={g.label} label={g.label} items={g.items} names={names} userId={userId} isAdmin={isAdmin} showProposal={!proposalId} onChanged={load} />
          ))}
        </div>
      )}
    </div>
  )
}

function Upcoming({ tasks, onComplete }) {
  const [today] = useState(() => ymd(new Date()))
  return (
    <div className="rounded-xl border border-fp-border">
      <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-fp-muted">Upcoming</p>
      <ul className="divide-y divide-fp-border">
        {tasks.map(t => {
          const overdue = t.due_date && t.due_date < today
          return (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
              <button
                type="button"
                onClick={() => onComplete(t)}
                aria-label={`Mark "${t.title}" done`}
                className="w-4 h-4 rounded border border-fp-muted hover:border-fp-brand hover:bg-fp-brand/10 shrink-0 flex items-center justify-center text-transparent hover:text-fp-brand"
              >
                <ActivityIcon name="check" className="w-3 h-3" />
              </button>
              <span className="text-fp-text text-sm flex-1 min-w-0 truncate">{t.title}</span>
              {t.profiles?.full_name && <span className="text-fp-muted text-xs hidden sm:inline">{t.profiles.full_name}</span>}
              <span className={`text-xs tabular-nums shrink-0 ${overdue ? 'text-red-500 font-semibold' : 'text-fp-muted'}`}>
                {t.due_date ? (overdue ? 'Overdue · ' : '') + dayLabel(t.due_date + 'T12:00:00') : 'No date'}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function DayGroup({ label, items, names, userId, isAdmin, showProposal, onChanged }) {
  // Fold runs of 3+ automatic updates into one expandable line
  const blocks = []
  items.forEach(a => {
    const last = blocks[blocks.length - 1]
    if (isSystem(a) && last?.system) last.items.push(a)
    else blocks.push({ system: isSystem(a), items: [a] })
  })

  return (
    <section>
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-fp-muted mb-2">{label}</h4>
      <div className="space-y-1">
        {blocks.map(b => b.system
          ? <SystemRun key={b.items[0].id} items={b.items} />
          : b.items.map(a => <ActivityItem key={a.id} a={a} names={names} userId={userId} isAdmin={isAdmin} showProposal={showProposal} onChanged={onChanged} />)
        )}
      </div>
    </section>
  )
}

function SystemRun({ items }) {
  const [open, setOpen] = useState(false)
  const shown = open || items.length <= 2 ? items : items.slice(0, 1)
  return (
    <div>
      {shown.map(a => (
        <div key={a.id} className="flex items-baseline gap-3 pl-[13px] py-1">
          <span className="w-1.5 h-1.5 rounded-full bg-fp-border shrink-0 translate-y-[-1px]" />
          <p className="text-fp-muted text-xs flex-1 min-w-0">
            {a.title}
            {a.profiles?.full_name && <span className="opacity-70"> · {a.profiles.full_name}</span>}
          </p>
          <span className="text-fp-muted text-[11px] tabular-nums shrink-0">{timeOf(whenOf(a))}</span>
        </div>
      ))}
      {!open && items.length > 2 && (
        <button type="button" onClick={() => setOpen(true)} className="pl-[34px] py-1 text-xs text-fp-muted hover:text-fp-text underline-offset-2 hover:underline">
          Show {items.length - 1} more updates
        </button>
      )}
    </div>
  )
}

function ActivityItem({ a, names, userId, isAdmin, showProposal, onChanged }) {
  const meta = typeMeta(a.type)
  const canModify = !isSystem(a) && (a.user_id === userId || isAdmin)
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState(null)
  const outcome = outcomeLabel(familyOf(a.type), a.outcome)
  const [showEdited, setShowEdited] = useState(false)
  const nameOf = (id) => names[id] || 'a former user'
  const loggedBySomeoneElse = a.created_by && a.created_by !== a.user_id
  const editedTip = a.edited_at ? `Edited by ${a.edited_by ? nameOf(a.edited_by) : 'someone'} · ${toDate(a.edited_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : null
  const backdated = a.occurred_at && Math.abs(toDate(a.occurred_at) - toDate(a.created_at)) > 15 * 60000

  const startEdit = () => {
    setDraft({ text: joinText(a.title, a.body), outcome: a.outcome || null, when: toLocalInput(whenOf(a)) })
    setEditing(true); setMenu(false); setErr('')
  }

  const saveEdit = async () => {
    const { title, body } = splitText(draft.text)
    if (!title) return
    if (new Date(draft.when) > new Date()) { setErr('"When" can’t be in the future.'); return }
    setBusy(true)
    const { error } = await supabase.from('activities')
      .update({ title, body, outcome: draft.outcome, occurred_at: new Date(draft.when).toISOString() })
      .eq('id', a.id)
    setBusy(false)
    if (error) { setErr('Couldn’t save changes. You can only edit your own entries.'); return }
    setEditing(false)
    onChanged()
  }

  const remove = async () => {
    setMenu(false)
    if (!window.confirm('Delete this activity? This can’t be undone.')) return
    const { error } = await supabase.from('activities').delete().eq('id', a.id)
    if (error) { setErr('Couldn’t delete this entry. You can only delete your own entries.'); return }
    onChanged()
  }

  return (
    <article className="group flex gap-3 rounded-xl px-2 py-2.5 -mx-2 hover:bg-fp-inset/60 transition-colors">
      <div className="relative shrink-0">
        <div className="w-8 h-8 rounded-full bg-fp-inset border border-fp-border flex items-center justify-center text-[11px] font-semibold text-fp-text">
          {initials(a.profiles?.full_name)}
        </div>
        <span className="absolute -bottom-1 -right-1 w-[18px] h-[18px] rounded-full flex items-center justify-center ring-2 ring-fp-card bg-fp-card">
          <span className={`w-full h-full rounded-full flex items-center justify-center ${meta.tone}`}><ActivityIcon name={meta.value} className="w-2.5 h-2.5" /></span>
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <p className="text-xs text-fp-muted flex-1 min-w-0">
            <span className="text-fp-text font-semibold">{a.profiles?.full_name || 'Someone'}</span>
            {' '}{verb(a.type)}
            {a.client_contacts?.full_name && <> with <span className="text-fp-text">{a.client_contacts.full_name}</span></>}
            {loggedBySomeoneElse && <span className="opacity-80"> · logged by {nameOf(a.created_by)}</span>}
            {editedTip && (
              <button type="button" title={editedTip} aria-label={editedTip} onClick={() => setShowEdited(v => !v)}
                className="ml-1.5 inline-block px-1.5 py-px rounded border border-fp-border text-[10px] font-medium text-fp-muted hover:text-fp-text align-middle">
                {showEdited ? editedTip : 'Edited'}
              </button>
            )}
          </p>
          <span className="text-fp-muted text-[11px] tabular-nums shrink-0" title={backdated ? `Logged ${toDate(a.created_at).toLocaleString()}` : undefined}>
            {timeOf(whenOf(a))}
          </span>
          {canModify && !editing && (
            <div className="relative shrink-0">
              <button type="button" onClick={() => setMenu(m => !m)} aria-label="Activity options"
                className="p-0.5 -m-0.5 rounded text-fp-muted hover:text-fp-text sm:opacity-0 group-hover:opacity-100 focus:opacity-100">
                <ActivityIcon name="dots" className="w-4 h-4" />
              </button>
              {menu && (
                <div className="absolute right-0 top-6 z-20 w-28 bg-fp-card border border-fp-border rounded-lg shadow-lg overflow-hidden" onMouseLeave={() => setMenu(false)}>
                  <button type="button" onClick={startEdit} className="w-full text-left px-3 py-2 text-xs text-fp-text hover:bg-fp-inset">Edit</button>
                  <button type="button" onClick={remove} className="w-full text-left px-3 py-2 text-xs text-red-500 hover:bg-fp-inset">Delete</button>
                </div>
              )}
            </div>
          )}
        </div>

        {editing ? (
          <div className="mt-2 space-y-2">
            <textarea
              id={`activity-edit-${a.id}`}
              value={draft.text}
              onChange={e => setDraft(d => ({ ...d, text: e.target.value }))}
              rows={3}
              style={{ fontSize: '16px' }}
              className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand resize-none"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              {(OUTCOMES[familyOf(a.type)] || []).map(o => (
                <button key={o.value} type="button" onClick={() => setDraft(d => ({ ...d, outcome: d.outcome === o.value ? null : o.value }))}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border ${draft.outcome === o.value ? 'border-fp-brand bg-fp-brand/10 text-fp-brand' : 'border-fp-border text-fp-muted'}`}>
                  {o.label}
                </button>
              ))}
              <input id={`activity-edit-when-${a.id}`} type="datetime-local" value={draft.when}
                onChange={e => setDraft(d => ({ ...d, when: e.target.value }))}
                className="bg-fp-card text-fp-text border border-fp-border rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:border-fp-brand" />
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={saveEdit} disabled={busy || !draft.text.trim()} className="bg-fp-brand text-white px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40">
                {busy ? 'Saving…' : 'Save'}
              </button>
              <button type="button" onClick={() => setEditing(false)} className="text-fp-muted hover:text-fp-text text-xs px-3 py-1.5">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-fp-text text-sm font-medium mt-0.5 break-words">
              {a.title}
              {outcome && (
                <span className={`ml-2 align-middle inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  a.outcome === 'connected' || a.outcome === 'held' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-fp-inset text-fp-muted'
                }`}>{outcome}</span>
              )}
            </p>
            {a.body && <p className="text-fp-muted text-sm mt-1 leading-relaxed whitespace-pre-line break-words">{a.body}</p>}
            {showProposal && a.proposal_id && a.proposals?.proposal_name && (
              <Link to={`/proposal/${a.proposal_id}`} className="inline-flex items-center gap-1 mt-1.5 text-xs text-fp-muted hover:text-fp-brand">
                <ActivityIcon name="doc" className="w-3 h-3" />{a.proposals.proposal_name}
              </Link>
            )}
          </>
        )}
        {err && <p className="text-red-500 text-xs mt-1" role="alert">{err}</p>}
      </div>
    </article>
  )
}

const verb = (type) => {
  switch (familyOf(type)) {
    case 'call': return 'logged a call'
    case 'email': return 'logged an email'
    case 'meeting': return 'logged a meeting'
    default: return 'added a note'
  }
}
