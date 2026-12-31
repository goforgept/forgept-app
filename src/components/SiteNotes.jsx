import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'

// Internal job site notes for a proposal (shared by ProposalDetail and the Designer).
// Notes always attach to the original proposal so every revision shows the same notes.
// Never rendered in client-facing output (PDF, signing page, public links, embedded designer).

const MAX_BODY = 20000

const fmtDate = (iso) => {
  try {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  } catch { return '' }
}

export default function SiteNotes({ proposalId, compact = false }) {
  const { profile, features } = useProfile()
  const [rootId, setRootId] = useState(null)
  const [orgId, setOrgId] = useState(null)
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [editBody, setEditBody] = useState('')
  const [summary, setSummary] = useState(null)
  const [summarizing, setSummarizing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [organizing, setOrganizing] = useState(false)
  const [roughText, setRoughText] = useState(null) // the user's text before Organize, for Undo + saved as the original
  const [openOriginal, setOpenOriginal] = useState(null)

  const isAdmin = profile?.role === 'admin' || profile?.org_role === 'admin' || !!profile?.org_roles?.is_admin
  const canManage = (n) => isAdmin || n.created_by === profile?.id
  const canSummarize = !!features?.aiAgent

  const load = useCallback(async () => {
    if (!proposalId) return
    const { data: p, error: pErr } = await supabase.from('proposals')
      .select('id, org_id, original_proposal_id').eq('id', proposalId).maybeSingle()
    if (pErr || !p) { setLoadError('Could not load notes.'); setLoading(false); return }
    const root = p.original_proposal_id || p.id
    setRootId(root)
    setOrgId(p.org_id)
    const { data, error: nErr } = await supabase.from('site_notes')
      .select('id, body, source, original_transcript, use_in_sow, created_by, created_at, updated_at, author:profiles!site_notes_created_by_fkey(full_name)')
      .eq('proposal_id', root)
      .order('created_at', { ascending: false })
    if (nErr) setLoadError('Could not load notes.')
    else { setLoadError(null); setNotes(data || []) }
    setLoading(false)
  }, [proposalId])

  // load() only sets state after its awaits resolve
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  const addNote = async (body, source = 'typed', original = null) => {
    const text = body.trim().slice(0, MAX_BODY)
    if (!text || !rootId || !orgId || !profile?.id) return false
    setSaving(true)
    setError(null)
    const { error: insErr } = await supabase.from('site_notes').insert({
      org_id: orgId, proposal_id: rootId, created_by: profile.id, source, body: text,
      ...(original ? { original_transcript: original.slice(0, MAX_BODY) } : {}),
    })
    setSaving(false)
    if (insErr) { setError('Could not save the note. Check your connection and try again.'); return false }
    await load()
    return true
  }

  const saveDraft = async () => {
    if (await addNote(draft, 'typed', roughText && roughText !== draft.trim() ? roughText : null)) { setDraft(''); setRoughText(null) }
  }

  const aiError = async (fnErr, fallback) => {
    try { return (await fnErr.context?.json())?.error || fallback } catch { return fallback }
  }

  const organize = async () => {
    const text = draft.trim()
    if (!text) return
    setOrganizing(true)
    setError(null)
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('summarize-site-notes', { body: { proposalId: rootId, mode: 'organize', text } })
      if (fnErr) setError(await aiError(fnErr, 'The AI request failed. Try again.'))
      else if (data?.note) { setRoughText(text); setDraft(data.note) }
      else setError(data?.error || 'The AI request failed. Try again.')
    } catch {
      setError('The AI request failed. Try again.')
    }
    setOrganizing(false)
  }

  const undoOrganize = () => { setDraft(roughText || ''); setRoughText(null) }

  const saveEdit = async (id) => {
    const text = editBody.trim().slice(0, MAX_BODY)
    if (!text) return
    setError(null)
    const { error: upErr } = await supabase.from('site_notes').update({ body: text }).eq('id', id)
    if (upErr) { setError('Could not save your changes.'); return }
    setEditingId(null)
    await load()
  }

  const toggleSow = async (n) => {
    setNotes(prev => prev.map(x => x.id === n.id ? { ...x, use_in_sow: !n.use_in_sow } : x))
    const { error: upErr } = await supabase.from('site_notes').update({ use_in_sow: !n.use_in_sow }).eq('id', n.id)
    if (upErr) { setError('Could not update the note.'); await load() }
  }

  const deleteNote = async (id) => {
    if (!window.confirm('Delete this note?')) return
    const { error: delErr } = await supabase.from('site_notes').delete().eq('id', id)
    if (delErr) { setError('Could not delete the note.'); return }
    setNotes(prev => prev.filter(n => n.id !== id))
  }

  const summarize = async () => {
    setSummarizing(true)
    setError(null)
    setSummary(null)
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('summarize-site-notes', { body: { proposalId: rootId } })
      if (fnErr) {
        setError(await aiError(fnErr, 'The AI summary failed. Try again.'))
      } else if (data?.summary) {
        setSummary(data.summary)
      } else {
        setError(data?.error || 'The AI summary failed. Try again.')
      }
    } catch {
      setError('The AI summary failed. Try again.')
    }
    setSummarizing(false)
  }

  const copySummary = async () => {
    try { await navigator.clipboard.writeText(summary); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
  }

  const saveSummary = async () => { if (await addNote(summary, 'ai_summary')) setSummary(null) }

  const inputClass = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'
  const humanNotes = notes.filter(n => n.source !== 'ai_summary').length

  return (
    <div className={compact ? '' : 'bg-fp-card border border-fp-border rounded-xl p-5'}>
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="text-fp-text font-semibold">Site Notes</h3>
        {canSummarize && humanNotes > 0 && (
          <button type="button" onClick={summarize} disabled={summarizing}
            className="text-xs font-medium px-3 py-1.5 rounded-lg border border-fp-border text-fp-muted hover:text-fp-text hover:border-[#C8622A]/50 disabled:opacity-50 transition-colors">
            {summarizing ? 'Summarizing...' : 'Summarize with AI'}
          </button>
        )}
      </div>
      <p className="text-fp-muted text-xs mb-4">Internal only. Never shown on the quote, PDF or signing page.</p>

      <textarea value={draft} onChange={e => { setDraft(e.target.value); if (!e.target.value.trim()) setRoughText(null) }}
        rows={roughText ? 8 : (compact ? 4 : 3)} maxLength={MAX_BODY}
        placeholder={canSummarize ? 'Type your notes however they come out, then click Organize with AI to clean them up...' : 'Site conditions, client requests, access, concerns...'}
        className={`${inputClass} resize-y`} />
      {roughText && <p className="text-fp-muted text-xs mt-1">Organized by AI. Check it and edit anything before adding. Your original text is kept with the note.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 mt-2">
        {roughText && (
          <button type="button" onClick={undoOrganize} className="px-3 py-1.5 text-xs font-medium rounded-lg text-fp-muted hover:text-fp-text">Undo</button>
        )}
        {canSummarize && !roughText && (
          <button type="button" onClick={organize} disabled={organizing || !draft.trim() || !rootId}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-fp-border text-fp-muted hover:text-fp-text hover:border-[#C8622A]/50 disabled:opacity-50 transition-colors">
            {organizing ? 'Organizing...' : 'Organize with AI'}
          </button>
        )}
        <button type="button" onClick={saveDraft} disabled={saving || !draft.trim() || !rootId}
          className="px-4 py-1.5 text-sm font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] disabled:opacity-50 transition-colors">
          {saving ? 'Saving...' : 'Add Note'}
        </button>
      </div>

      {error && <p className="text-red-400 text-xs mt-2">{error}</p>}

      {summary && (
        <div className="mt-4 border border-[#C8622A]/40 bg-[#C8622A]/5 rounded-lg p-4">
          <p className="text-[#C8622A] text-xs font-semibold uppercase tracking-wide mb-2">AI summary (draft)</p>
          <p className="text-fp-text text-sm whitespace-pre-wrap">{summary}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={saveSummary} disabled={saving}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] disabled:opacity-50">Save as note</button>
            <button type="button" onClick={copySummary}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-fp-border text-fp-muted hover:text-fp-text">{copied ? 'Copied' : 'Copy'}</button>
            <button type="button" onClick={() => setSummary(null)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg text-fp-muted hover:text-fp-text">Dismiss</button>
          </div>
        </div>
      )}

      <div className="mt-4 space-y-3">
        {loading && <p className="text-fp-muted text-sm">Loading notes...</p>}
        {loadError && <p className="text-red-400 text-sm">{loadError}</p>}
        {!loading && !loadError && notes.length === 0 && (
          <p className="text-fp-muted text-sm">No notes yet. Add what you saw on site so the whole team has it.</p>
        )}
        {notes.map(n => (
          <div key={n.id} className="border border-fp-border rounded-lg p-3 bg-fp-inset/40">
            <div className="flex items-start justify-between gap-2 mb-1">
              <p className="text-fp-muted text-xs">
                {n.source === 'ai_summary' ? 'AI summary' : (n.author?.full_name || 'Former user')} · {fmtDate(n.created_at)}
                {n.updated_at && n.updated_at !== n.created_at && new Date(n.updated_at) - new Date(n.created_at) > 60000 && ' · edited'}
              </p>
              {canManage(n) && editingId !== n.id && (
                <div className="flex gap-3 shrink-0">
                  <button type="button" onClick={() => { setEditingId(n.id); setEditBody(n.body) }} className="text-fp-muted hover:text-fp-text text-xs">Edit</button>
                  <button type="button" onClick={() => deleteNote(n.id)} className="text-fp-muted hover:text-red-400 text-xs">Delete</button>
                </div>
              )}
            </div>
            {editingId === n.id ? (
              <div>
                <textarea value={editBody} onChange={e => setEditBody(e.target.value)} rows={4} maxLength={MAX_BODY} className={`${inputClass} resize-y`} />
                <div className="flex justify-end gap-2 mt-2">
                  <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1 text-xs text-fp-muted hover:text-fp-text">Cancel</button>
                  <button type="button" onClick={() => saveEdit(n.id)} disabled={!editBody.trim()}
                    className="px-3 py-1 text-xs font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] disabled:opacity-50">Save</button>
                </div>
              </div>
            ) : (
              <p className="text-fp-text text-sm whitespace-pre-wrap break-words">{n.body}</p>
            )}
            {n.original_transcript && n.source === 'typed' && editingId !== n.id && (
              <div className="mt-2">
                <button type="button" onClick={() => setOpenOriginal(openOriginal === n.id ? null : n.id)} className="text-fp-muted hover:text-fp-text text-xs">
                  {openOriginal === n.id ? 'Hide original' : 'Show original'}
                </button>
                {openOriginal === n.id && <p className="text-fp-muted text-xs whitespace-pre-wrap break-words mt-1 border-l-2 border-fp-border pl-2">{n.original_transcript}</p>}
              </div>
            )}
            <label className={`flex items-center gap-2 mt-2 text-xs ${canManage(n) ? 'cursor-pointer text-fp-muted' : 'text-fp-muted/60'}`}>
              <input type="checkbox" checked={!!n.use_in_sow} disabled={!canManage(n)} onChange={() => toggleSow(n)} className="accent-[#C8622A]" />
              Use in SOW
            </label>
          </div>
        ))}
      </div>
    </div>
  )
}
