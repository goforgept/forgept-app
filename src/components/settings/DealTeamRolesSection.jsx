import { useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { DEFAULT_DEAL_ROLES, loadDealRoles } from '../../lib/dealTeam'

// Admin-editable list of roles people can have on a deal (Sales Engineer, PM, ...)
export default function DealTeamRolesSection({ orgId }) {
  const [roles, setRoles] = useState([])
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => { if (orgId) loadDealRoles(orgId).then(setRoles) }, [orgId])

  const save = async (next) => {
    setSaving(true)
    setMessage('')
    const { error } = await supabase.from('organizations').update({ deal_team_roles: next }).eq('id', orgId)
    setSaving(false)
    if (error) { setMessage('Couldn’t save roles. Try again.'); return }
    setRoles(next)
    setMessage('Saved')
    setTimeout(() => setMessage(''), 1500)
  }

  const add = () => {
    const name = draft.trim().slice(0, 40)
    if (!name) return
    if (roles.some(r => r.toLowerCase() === name.toLowerCase())) { setMessage('That role already exists.'); return }
    setDraft('')
    save([...roles, name])
  }

  const remove = (name) => {
    if (roles.length <= 1) { setMessage('Keep at least one role.'); return }
    save(roles.filter(r => r !== name))
  }

  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= roles.length) return
    const next = [...roles];[next[i], next[j]] = [next[j], next[i]]
    save(next)
  }

  return (
    <div className="bg-fp-card border border-fp-border rounded-xl p-5 space-y-4">
      <div>
        <h4 className="text-fp-text font-semibold text-sm">Deal team roles</h4>
        <p className="text-fp-muted text-xs mt-0.5">
          Roles people can have when added to a deal’s team (for example Sales Engineer). Removing a role here doesn’t change deals that already use it.
        </p>
      </div>

      <ul className="flex flex-wrap gap-2">
        {roles.map((r, i) => (
          <li key={r} className="flex items-center gap-1 bg-fp-inset border border-fp-border rounded-full pl-3 pr-1 py-1 text-xs text-fp-text">
            {r}
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || saving} aria-label={`Move ${r} left`} className="px-1 text-fp-muted hover:text-fp-text disabled:opacity-30">‹</button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === roles.length - 1 || saving} aria-label={`Move ${r} right`} className="px-1 text-fp-muted hover:text-fp-text disabled:opacity-30">›</button>
            <button type="button" onClick={() => remove(r)} disabled={saving} aria-label={`Remove ${r}`} className="px-1.5 text-fp-muted hover:text-red-500">×</button>
          </li>
        ))}
      </ul>

      <div className="flex gap-2 items-center flex-wrap">
        <input
          id="deal-role-new"
          type="text"
          value={draft}
          maxLength={40}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
          placeholder="New role, e.g. Solutions Architect"
          className="bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand w-64 max-w-full"
        />
        <button type="button" onClick={add} disabled={!draft.trim() || saving}
          className="px-4 py-2 bg-fp-brand text-white text-sm font-semibold rounded-lg hover:bg-[#b5571f] disabled:opacity-40">
          Add role
        </button>
        <button type="button" onClick={() => save(DEFAULT_DEAL_ROLES)} disabled={saving} className="text-fp-muted hover:text-fp-text text-xs px-2">
          Reset to defaults
        </button>
        {message && <span className="text-fp-muted text-xs" role="status">{message}</span>}
      </div>
    </div>
  )
}
