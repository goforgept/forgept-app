import { useState } from 'react'

const initials = (name) => {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function Avatar({ name, size = 'w-7 h-7 text-[11px]' }) {
  return (
    <span className={`${size} rounded-full bg-fp-inset border border-fp-border flex items-center justify-center font-semibold text-fp-text shrink-0`}>
      {initials(name)}
    </span>
  )
}

const selectClass = 'bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2.5 py-2 text-sm focus:outline-none focus:border-fp-brand'

// Deal team: the owner plus teammates, each with a role. Everyone on the team can edit the deal.
export default function DealTeamModal({ orgProfiles, ownerId, team, roles, canEdit, onAdd, onRemove, onRoleChange, onClose }) {
  const [pick, setPick] = useState('')
  const [pickRole, setPickRole] = useState(roles[0] || '')
  const [busy, setBusy] = useState(false)

  const nameOf = (id) => orgProfiles.find(p => p.id === id)?.full_name || 'Former teammate'
  const onTeam = new Set([ownerId, ...team.map(t => t.id)])
  const available = orgProfiles.filter(p => !onTeam.has(p.id) && !p.deactivated_at)
  // Keep roles that are on this deal even if an admin later removed them from the list
  const roleOptions = (current) => (current && !roles.includes(current) ? [current, ...roles] : roles)

  const run = async (fn) => { setBusy(true); try { await fn() } finally { setBusy(false) } }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 sm:px-4" onClick={onClose}>
      <div className="bg-fp-card w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[90dvh]" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-fp-border">
          <h3 className="text-fp-text font-bold text-lg">Deal team</h3>
          <p className="text-fp-muted text-sm mt-0.5">Everyone on the team can edit this deal and gets notified when its stage changes or it’s won or lost.</p>
        </div>

        <div className="p-5 space-y-2 overflow-y-auto">
          <div className="flex items-center gap-3 py-2">
            <Avatar name={nameOf(ownerId)} />
            <div className="flex-1 min-w-0">
              <p className="text-fp-text text-sm font-medium truncate">{nameOf(ownerId)}</p>
              <p className="text-fp-muted text-xs">Owner (rep)</p>
            </div>
          </div>

          {team.map(t => (
            <div key={t.id} className="flex items-center gap-3 py-2 border-t border-fp-border">
              <Avatar name={nameOf(t.id)} />
              <p className="text-fp-text text-sm font-medium flex-1 min-w-0 truncate">{nameOf(t.id)}</p>
              {canEdit ? (
                <>
                  <select
                    id={`deal-role-${t.id}`}
                    aria-label={`Role for ${nameOf(t.id)}`}
                    value={t.role || ''}
                    disabled={busy}
                    onChange={e => run(() => onRoleChange(t.id, e.target.value || null))}
                    className={`${selectClass} py-1.5 text-xs max-w-[10rem]`}
                  >
                    <option value="">No role</option>
                    {roleOptions(t.role).map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <button type="button" disabled={busy} onClick={() => run(() => onRemove(t.id))}
                    aria-label={`Remove ${nameOf(t.id)} from the deal team`}
                    className="text-fp-muted hover:text-red-500 text-lg leading-none px-1 disabled:opacity-40">×</button>
                </>
              ) : (
                <span className="text-fp-muted text-xs">{t.role || 'Team member'}</span>
              )}
            </div>
          ))}

          {team.length === 0 && <p className="text-fp-muted text-sm py-2 border-t border-fp-border">No teammates yet.</p>}
        </div>

        {canEdit && (
          <div className="p-5 border-t border-fp-border space-y-2">
            <p className="text-fp-muted text-xs font-semibold uppercase tracking-wider">Add teammate</p>
            {available.length === 0 ? (
              <p className="text-fp-muted text-sm">Everyone on your team is already on this deal.</p>
            ) : (
              <div className="flex gap-2 flex-wrap">
                <select id="deal-team-person" aria-label="Teammate" value={pick} onChange={e => setPick(e.target.value)} className={`${selectClass} flex-1 min-w-[10rem]`}>
                  <option value="">Choose a person…</option>
                  {available.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                </select>
                <select id="deal-team-role" aria-label="Role" value={pickRole} onChange={e => setPickRole(e.target.value)} className={selectClass}>
                  <option value="">No role</option>
                  {roles.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <button type="button" disabled={!pick || busy}
                  onClick={() => run(async () => { await onAdd(pick, pickRole || null); setPick('') })}
                  className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] disabled:opacity-40">
                  {busy ? 'Saving…' : 'Add'}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="px-5 pb-5">
          <button type="button" onClick={onClose} className="w-full py-2 text-fp-muted hover:text-fp-text text-sm">Done</button>
        </div>
      </div>
    </div>
  )
}
