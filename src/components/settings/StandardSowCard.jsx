import { useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { useProfile } from '../../context/ProfileContext'
import RichTextEditor from '../proposal/RichTextEditor'
import { DEFAULT_MFR_SOW } from '../../lib/defaultSow'

/**
 * Settings → Proposals (manufacturers only): the standard Scope of Work reps drop into a proposal
 * instead of generating one with AI. Stored on organizations.default_scope_of_work.
 */
export default function StandardSowCard({ readOnly = false }) {
  const { profile } = useProfile()
  const orgId = profile?.org_id
  const isMfr = profile?.organizations?.org_type === 'manufacturer'
  const [text, setText] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  const [usingDefault, setUsingDefault] = useState(false)

  useEffect(() => {
    if (!orgId || !isMfr) return
    supabase.from('organizations').select('default_scope_of_work').eq('id', orgId).single()
      .then(({ data, error }) => {
        if (error) setMissing(true)
        else { setText(data?.default_scope_of_work || DEFAULT_MFR_SOW); setUsingDefault(!data?.default_scope_of_work) }
        setLoaded(true)
      })
  }, [orgId, isMfr])

  if (!isMfr) return null

  const save = async () => {
    setSaving(true); setMsg(null)
    const { error } = await supabase.from('organizations').update({ default_scope_of_work: text || null }).eq('id', orgId)
    setSaving(false)
    if (!error) setUsingDefault(false)
    setMsg(error ? { error: true, text: `Not saved: ${error.message}` } : { text: 'Saved' })
  }

  return (
    <div className="bg-fp-card rounded-xl p-6">
      <h3 className="text-fp-text font-bold mb-1">Standard Scope of Work</h3>
      <p className="text-fp-muted text-sm mb-4">
        Reps add this to a proposal with one click, then edit it if needed.
        You can use {'{{clientName}}'}, {'{{proposalName}}'}, {'{{companyName}}'} and {'{{repName}}'}; they're filled in when it's added.
      </p>
      {missing ? (
        <p className="text-yellow-500 text-sm">This needs a quick database update before it can be used.</p>
      ) : !loaded ? (
        <p className="text-fp-muted text-sm">Loading…</p>
      ) : (
        <>
          {usingDefault && <p className="text-fp-muted text-xs mb-2">This is ForgePt's starting SOW. Reps already get it; change it and save to make it yours.</p>}
          <RichTextEditor value={text} onChange={v => !readOnly && setText(v)} rows={10} readOnly={readOnly}
            placeholder="e.g. {{companyName}} will supply the equipment listed in this proposal for {{proposalName}}…" />
          {!readOnly && (
            <div className="flex items-center justify-end gap-3 mt-3">
              {!usingDefault && (
                <button onClick={() => { if (window.confirm('Replace your SOW with the ForgePt starting text? (Not saved until you click Save.)')) setText(DEFAULT_MFR_SOW) }}
                  className="text-fp-muted hover:text-fp-text text-xs mr-auto">Reset to starting text</button>
              )}
              {msg && <span className={`text-sm ${msg.error ? 'text-red-400' : 'text-green-500'}`}>{msg.text}</span>}
              <button onClick={save} disabled={saving}
                className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                {saving ? 'Saving…' : 'Save standard SOW'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
