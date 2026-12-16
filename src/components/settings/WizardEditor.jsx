import { useEffect, useMemo, useState } from 'react'
import { fetchCatalog, fetchVersionDefinition, saveEditedDefinition, publishVersion } from '../../lib/productWizard/api'
import { validateDefinition, qtyMode, qtyExpr, describeQty } from '../../lib/productWizard/validate'
import { optionsOf, describeCondition } from '../../lib/productWizard/conditions'
import { evaluateWizard, pruneAnswers, visibleQuestions, runTests } from '../../lib/productWizard/engine'
import { QuestionField } from '../proposal/ProductWizardModal'

const inputClass = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'
const smallBtn = 'bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs hover:bg-fp-hover transition-colors disabled:opacity-40'
const primaryBtn = 'bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50'
const TYPES = [
  { value: 'pick_one', label: 'Pick one' },
  { value: 'pick_many', label: 'Pick many' },
  { value: 'number', label: 'Number' },
  { value: 'yes_no', label: 'Yes / No' },
]
const typeLabel = (t) => TYPES.find(x => x.value === t)?.label || t
const isPick = (t) => t === 'pick_one' || t === 'pick_many'
const nextKey = (prefix, keys, pad = 0) => {
  const n = Math.max(0, ...keys.map(k => parseInt(String(k).replace(/^\D+/, ''), 10) || 0)) + 1
  return `${prefix}${String(n).padStart(pad, '0')}`
}
const move = (arr, i, d) => {
  const j = i + d
  if (j < 0 || j >= arr.length) return arr
  const out = [...arr]; [out[i], out[j]] = [out[j], out[i]]; return out
}
const defaultCondition = (q) => q.answer_type === 'number' ? { gte: 1 } : q.answer_type === 'pick_many' ? { any: [] } : { in: [] }
const pickQuestionFields = (q) => ({ question_key: q.question_key, section: q.section || '', text: q.text || '', answer_type: q.answer_type,
  required: !!q.required, options: Array.isArray(q.options) ? q.options : [], show_if: q.show_if || null, help_text: q.help_text || '' })
const pickRuleFields = (r) => ({ rule_key: r.rule_key, rule_type: r.rule_type, product_line: r.product_line || '', product_id: r.product_id || null,
  sku: r.sku || '', qty_expr: r.qty_expr || '', message: r.message || '', conditions: r.conditions || {} })
const pickTestFields = (t) => ({ test_key: t.test_key, scenario: t.scenario || '', answers: t.answers || {}, expected: Array.isArray(t.expected) ? t.expected : [] })

/**
 * Settings → Product Wizards → Edit. Build questions and rules in the app (no Excel needed) and try them out.
 * Saving never changes a published version: it saves a draft, which an admin then publishes.
 * wizard = null builds a new wizard.
 */
export default function WizardEditor({ orgId, wizard, onClose, onSaved }) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [catalog, setCatalog] = useState([])
  const [baseVersion, setBaseVersion] = useState(null) // the version being edited (latest)
  const [wizardId, setWizardId] = useState(wizard?.id || null)
  const [name, setName] = useState(wizard?.name || '')
  const [category, setCategory] = useState(wizard?.product_category || '')
  const [questions, setQuestions] = useState([])
  const [rules, setRules] = useState([])
  const [tests, setTests] = useState([])
  const [tab, setTab] = useState('questions')
  const [openKey, setOpenKey] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const base = wizard?.versions?.[0] || null
        const [cat, def] = await Promise.all([fetchCatalog(orgId), base ? fetchVersionDefinition(base.id) : null])
        if (cancelled) return
        setCatalog(cat)
        setBaseVersion(base)
        if (def) {
          setQuestions(def.questions.map(pickQuestionFields))
          setRules(def.rules.map(pickRuleFields))
          setTests(def.tests.map(pickTestFields))
        }
      } catch (e) { if (!cancelled) setLoadError(e.message) }
      finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [orgId, wizard])

  const catalogById = useMemo(() => new Map(catalog.map(p => [p.id, p])), [catalog])
  const check = useMemo(() => validateDefinition({ questions, rules, tests }, catalogById), [questions, rules, tests, catalogById])
  const problemsFor = (kind, key) => check.errors.filter(e => e.ref?.kind === kind && e.ref.key === key)

  const flash = (text, error = false) => { setMsg({ text, error }); if (!error) setTimeout(() => setMsg(null), 4000) }
  const touch = () => setDirty(true)

  // ── Question edits ─────────────────────────────────────────────────────────
  const updateQuestion = (key, patch) => {
    touch()
    setQuestions(prev => prev.map(q => {
      if (q.question_key !== key) return q
      const next = { ...q, ...patch }
      if (patch.answer_type && !isPick(patch.answer_type)) next.options = []
      return next
    }))
    // Pick one ↔ Pick many: keep the rule conditions on this question, just switch "is" ↔ "includes"
    if (patch.answer_type) {
      const conv = (c) => {
        if (!c) return c
        if (patch.answer_type === 'pick_many' && c.in) return { any: c.in }
        if (patch.answer_type !== 'pick_many' && c.any) return { in: c.any }
        return c
      }
      setRules(prev => prev.map(r => r.conditions?.[key] ? { ...r, conditions: { ...r.conditions, [key]: conv(r.conditions[key]) } } : r))
      setQuestions(prev => prev.map(q => q.show_if?.question === key ? { ...q, show_if: { ...q.show_if, condition: conv(q.show_if.condition) } } : q))
    }
  }
  // Renaming an answer choice carries the new text into every rule, show-if and test that used it
  const renameOption = (key, oldText, newText) => {
    touch()
    const swap = (list) => list.map(o => o === oldText ? newText : o)
    const conv = (c) => c?.in ? { in: swap(c.in) } : c?.any ? { any: swap(c.any) } : c
    setQuestions(prev => prev.map(q => {
      let n = q
      if (q.question_key === key) n = { ...n, options: swap(q.options) }
      if (q.show_if?.question === key) n = { ...n, show_if: { ...q.show_if, condition: conv(q.show_if.condition) } }
      return n
    }))
    setRules(prev => prev.map(r => r.conditions?.[key] ? { ...r, conditions: { ...r.conditions, [key]: conv(r.conditions[key]) } } : r))
    setTests(prev => prev.map(t => {
      const a = t.answers?.[key]
      if (a == null) return t
      return { ...t, answers: { ...t.answers, [key]: Array.isArray(a) ? swap(a) : (a === oldText ? newText : a) } }
    }))
  }
  const usesOf = (key) => rules.filter(r => r.conditions?.[key] || new RegExp(`\\b${key}\\b`, 'i').test(r.qty_expr || '')).length
    + questions.filter(q => q.show_if?.question === key).length
  const addQuestion = () => {
    const key = nextKey('Q', questions.map(q => q.question_key))
    const section = questions[questions.length - 1]?.section || ''
    touch()
    setQuestions(prev => [...prev, { question_key: key, section, text: '', answer_type: 'pick_one', required: true, options: [], show_if: null, help_text: '' }])
    setOpenKey(`q:${key}`)
  }
  const deleteQuestion = (q) => {
    const n = usesOf(q.question_key)
    if (!window.confirm(n
      ? `Delete ${q.question_key}? ${n} rule${n === 1 ? '' : 's'} or question${n === 1 ? '' : 's'} use it and will be flagged so you can fix them.`
      : `Delete ${q.question_key}${q.text ? ` "${q.text}"` : ''}?`)) return
    touch()
    setQuestions(prev => prev.filter(x => x.question_key !== q.question_key))
  }

  // ── Rule edits ─────────────────────────────────────────────────────────────
  const updateRule = (key, patch) => { touch(); setRules(prev => prev.map(r => r.rule_key === key ? { ...r, ...patch } : r)) }
  const addRule = (type) => {
    const key = nextKey('R', rules.map(r => r.rule_key), 3)
    touch()
    setRules(prev => [...prev, { rule_key: key, rule_type: type, product_line: '', product_id: null, sku: '', qty_expr: type === 'add_part' ? '1' : '', message: '', conditions: {} }])
    setOpenKey(`r:${key}`)
  }
  const duplicateRule = (r) => {
    const key = nextKey('R', rules.map(x => x.rule_key), 3)
    touch()
    setRules(prev => {
      const i = prev.findIndex(x => x.rule_key === r.rule_key)
      const out = [...prev]; out.splice(i + 1, 0, { ...r, rule_key: key, conditions: { ...r.conditions } }); return out
    })
    setOpenKey(`r:${key}`)
  }
  const deleteRule = (r) => {
    if (!window.confirm(`Delete rule ${r.rule_key}?`)) return
    touch()
    setRules(prev => prev.filter(x => x.rule_key !== r.rule_key))
  }

  // ── Save / publish ─────────────────────────────────────────────────────────
  const save = async (andPublish = false) => {
    if (!name.trim()) { flash('Give the wizard a name.', true); return null }
    const blank = questions.find(q => !q.text.trim())
    if (blank) { setTab('questions'); setOpenKey(`q:${blank.question_key}`); flash(`${blank.question_key} needs question text before you can save.`, true); return null }
    if (andPublish && check.errors.length) { flash(`Fix the ${check.errors.length} problem${check.errors.length === 1 ? '' : 's'} listed above before publishing.`, true); return null }
    setBusy(true)
    try {
      const res = await saveEditedDefinition({ orgId, wizardId, name, productCategory: category, baseVersion, def: { questions, rules, tests }, catalogById })
      setWizardId(res.wizardId)
      let v = { id: res.versionId, version: res.version, status: 'draft' }
      if (andPublish) {
        await publishVersion(res.wizardId, res.versionId)
        v = { ...v, status: 'published' }
      }
      setBaseVersion(v)
      setDirty(false)
      flash(andPublish ? `v${v.version} is live for reps.` : `Saved draft v${v.version}. Publish it when it's ready.`)
      onSaved?.()
      return v
    } catch (e) {
      flash(`Could not save: ${e.message}`, true)
      return null
    } finally { setBusy(false) }
  }
  const close = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return
    onClose()
  }
  useEffect(() => {
    if (!dirty) return
    const h = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const jumpTo = (ref) => {
    if (!ref) return
    if (ref.kind === 'question') { setTab('questions'); setOpenKey(`q:${ref.key}`) }
    if (ref.kind === 'rule') { setTab('rules'); setOpenKey(`r:${ref.key}`) }
    if (ref.kind === 'test') setTab('test')
  }

  if (loading) return <p className="text-fp-muted text-sm">Loading wizard…</p>
  if (loadError) return (
    <div className="space-y-3">
      <p className="text-red-400 text-sm">Could not load the wizard: {loadError}</p>
      <button onClick={onClose} className={smallBtn}>← Back</button>
    </div>
  )

  const sections = [...new Set(questions.map(q => q.section).filter(Boolean))]
  const productLines = [...new Set(rules.map(r => r.product_line).filter(Boolean))]
  const editingNote = baseVersion
    ? baseVersion.status === 'draft' ? `Editing draft v${baseVersion.version}` : `Editing a copy of v${baseVersion.version} (${baseVersion.status}). Saving creates a new draft; reps keep using the live version until you publish.`
    : 'New wizard'

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button onClick={close} className="text-fp-muted hover:text-fp-text text-sm">← All wizards</button>
          <p className="text-fp-muted text-xs mt-1">{editingNote}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && <span className="text-yellow-500 text-xs">Unsaved changes</span>}
          <button onClick={() => save(false)} disabled={busy} className={smallBtn + ' !px-4 !py-2 !text-sm'}>{busy ? 'Saving…' : 'Save draft'}</button>
          <button onClick={() => save(true)} disabled={busy || check.errors.length > 0} className={primaryBtn}
            title={check.errors.length ? 'Fix the problems first' : ''}>Save &amp; publish</button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label htmlFor="wiz-ed-name" className="text-fp-muted text-xs">Wizard name <span className="text-[#C8622A]">*</span>
          <input id="wiz-ed-name" value={name} maxLength={200} onChange={e => { setName(e.target.value); touch() }} placeholder="e.g. Intercom system" className={`${inputClass} mt-1`} />
        </label>
        <label htmlFor="wiz-ed-cat" className="text-fp-muted text-xs">Product category
          <input id="wiz-ed-cat" value={category} maxLength={200} onChange={e => { setCategory(e.target.value); touch() }} placeholder="e.g. Intercom" className={`${inputClass} mt-1`} />
        </label>
      </div>

      {msg && <p className={`text-sm ${msg.error ? 'text-red-400' : 'text-green-500'}`}>{msg.text}</p>}

      <ProblemList errors={check.errors} warnings={check.warnings} onJump={jumpTo} />

      {/* Tabs */}
      <div className="flex gap-1 border-b border-fp-border">
        {[['questions', `Questions (${questions.length})`], ['rules', `Rules (${rules.length})`], ['test', `Try it${tests.length ? ` · ${tests.length} test${tests.length === 1 ? '' : 's'}` : ''}`]].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-3 py-2 text-sm -mb-px border-b-2 transition-colors ${tab === k ? 'border-fp-brand text-fp-text font-semibold' : 'border-transparent text-fp-muted hover:text-fp-text'}`}>{label}</button>
        ))}
      </div>

      {tab === 'questions' && (
        <div className="space-y-2">
          <p className="text-fp-muted text-xs">Reps see these in order, one section per step. Question IDs (Q1, Q2…) stay the same when you reorder, so rules keep working.</p>
          {questions.map((q, i) => (
            <QuestionCard key={q.question_key} q={q} index={i} questions={questions} sections={sections}
              open={openKey === `q:${q.question_key}`} onToggle={() => setOpenKey(openKey === `q:${q.question_key}` ? null : `q:${q.question_key}`)}
              problems={problemsFor('question', q.question_key)} uses={usesOf(q.question_key)}
              onChange={patch => updateQuestion(q.question_key, patch)} onRenameOption={(a, b) => renameOption(q.question_key, a, b)}
              onMove={d => { touch(); setQuestions(prev => move(prev, i, d)) }} onDelete={() => deleteQuestion(q)} />
          ))}
          <button onClick={addQuestion} className={smallBtn}>+ Add question</button>
        </div>
      )}

      {tab === 'rules' && (
        <RulesTab rules={rules} questions={questions} catalog={catalog} catalogById={catalogById} productLines={productLines}
          openKey={openKey} setOpenKey={setOpenKey} problemsFor={problemsFor}
          onChange={updateRule} onAdd={addRule} onDuplicate={duplicateRule} onDelete={deleteRule}
          onMove={(i, d) => { touch(); setRules(prev => move(prev, i, d)) }} />
      )}

      {tab === 'test' && (
        <TryIt questions={questions} rules={rules} tests={tests} catalogById={catalogById} hasErrors={check.errors.length > 0}
          onTests={fn => { touch(); setTests(fn) }} />
      )}
    </div>
  )
}

// ── Problems ─────────────────────────────────────────────────────────────────
function ProblemList({ errors, warnings, onJump }) {
  const [open, setOpen] = useState(false)
  if (!errors.length && !warnings.length) return <p className="text-green-500 text-sm">✓ Ready to publish</p>
  const items = [...errors.map(e => ({ ...e, tone: 'error' })), ...warnings.map(w => ({ ...w, tone: 'warn' }))]
  return (
    <div className="bg-fp-inset rounded-lg p-3">
      <button onClick={() => setOpen(o => !o)} className="text-sm text-left w-full flex items-center gap-3">
        {errors.length > 0 && <span className="text-red-400 font-medium">{errors.length} problem{errors.length === 1 ? '' : 's'} to fix before publishing</span>}
        {warnings.length > 0 && <span className="text-yellow-500">{warnings.length} warning{warnings.length === 1 ? '' : 's'}</span>}
        <span className="text-fp-muted text-xs ml-auto">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1 max-h-60 overflow-y-auto">
          {items.map((it, i) => (
            <li key={i}>
              <button onClick={() => onJump(it.ref)} disabled={!it.ref} className="text-xs text-left text-fp-text hover:underline disabled:no-underline">
                <span className={it.tone === 'error' ? 'text-red-400' : 'text-yellow-500'}>{it.tone === 'error' ? '●' : '▲'}</span>{' '}
                <span className="text-fp-muted">{it.where}:</span> {it.message}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Questions ────────────────────────────────────────────────────────────────
function QuestionCard({ q, index, questions, sections, open, onToggle, problems, uses, onChange, onRenameOption, onMove, onDelete }) {
  const earlier = questions.slice(0, index)
  const showIfQ = q.show_if ? questions.find(x => x.question_key === q.show_if.question) : null
  const newSection = index === 0 || questions[index - 1].section !== q.section
  return (
    <>
      {newSection && q.section && <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide pt-2">{q.section}</p>}
      <div className={`bg-fp-card border rounded-xl ${problems.length ? 'border-red-400/50' : 'border-fp-border'}`}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <button onClick={onToggle} className="flex-1 min-w-0 text-left">
            <p className="text-fp-text text-sm truncate">
              <span className="text-fp-muted text-xs mr-2">{q.question_key}</span>
              {q.text || <span className="text-fp-muted italic">New question</span>}
              {q.required && <span className="text-[#C8622A]"> *</span>}
            </p>
            <p className="text-fp-muted text-xs truncate">
              {typeLabel(q.answer_type)}{isPick(q.answer_type) && q.options.length ? `: ${q.options.join(', ')}` : ''}
              {showIfQ ? ` · only if ${showIfQ.question_key} ${describeCondition(q.show_if.condition)}` : ''}
              {!uses ? ' · not used yet' : ''}
            </p>
          </button>
          <button onClick={() => onMove(-1)} disabled={index === 0} className="text-fp-muted hover:text-fp-text disabled:opacity-30 px-1" aria-label="Move up">↑</button>
          <button onClick={() => onMove(1)} disabled={index === questions.length - 1} className="text-fp-muted hover:text-fp-text disabled:opacity-30 px-1" aria-label="Move down">↓</button>
          <button onClick={onToggle} className="text-fp-muted hover:text-fp-text text-xs px-1">{open ? 'Close' : 'Edit'}</button>
        </div>
        {open && (
          <div className="border-t border-fp-border px-3 py-3 space-y-3">
            {problems.map((p, i) => <p key={i} className="text-red-400 text-xs">● {p.message}</p>)}
            <label htmlFor={`q-text-${q.question_key}`} className="block text-fp-muted text-xs">Question
              <input id={`q-text-${q.question_key}`} autoFocus={!q.text} value={q.text} maxLength={1000} onChange={e => onChange({ text: e.target.value })}
                placeholder="e.g. How many entrances?" className={`${inputClass} mt-1`} />
            </label>
            <div className="grid sm:grid-cols-3 gap-3">
              <label htmlFor={`q-type-${q.question_key}`} className="text-fp-muted text-xs">Answer type
                <select id={`q-type-${q.question_key}`} value={q.answer_type} onChange={e => onChange({ answer_type: e.target.value })} className={`${inputClass} mt-1`}>
                  {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <label htmlFor={`q-sec-${q.question_key}`} className="text-fp-muted text-xs">Section (one step per section)
                <input id={`q-sec-${q.question_key}`} list={`q-sections-${q.question_key}`} value={q.section} maxLength={200} onChange={e => onChange({ section: e.target.value })}
                  placeholder="e.g. Site" className={`${inputClass} mt-1`} />
                <datalist id={`q-sections-${q.question_key}`}>{sections.map(s => <option key={s} value={s} />)}</datalist>
              </label>
              <label className="text-fp-muted text-xs flex items-center gap-2 sm:mt-6">
                <input type="checkbox" checked={q.required} onChange={e => onChange({ required: e.target.checked })} /> Required
              </label>
            </div>

            {isPick(q.answer_type) && (
              <OptionsEditor q={q} onChange={onChange} onRename={onRenameOption} />
            )}

            <label htmlFor={`q-help-${q.question_key}`} className="block text-fp-muted text-xs">Help text (optional)
              <input id={`q-help-${q.question_key}`} value={q.help_text} maxLength={2000} onChange={e => onChange({ help_text: e.target.value })}
                placeholder="Shown under the question" className={`${inputClass} mt-1`} />
            </label>

            <div className="text-fp-muted text-xs space-y-1.5">
              <p>Show this question</p>
              <div className="flex flex-wrap items-start gap-2">
                <select aria-label="Show only if" value={q.show_if?.question || ''}
                  onChange={e => {
                    const ref = earlier.find(x => x.question_key === e.target.value)
                    onChange({ show_if: ref ? { question: ref.question_key, condition: defaultCondition(ref) } : null })
                  }} className={`${inputClass} !w-auto max-w-full`}>
                  <option value="">Always</option>
                  {earlier.map(x => <option key={x.question_key} value={x.question_key}>Only if {x.question_key} {x.text ? `"${x.text.slice(0, 40)}"` : ''}…</option>)}
                </select>
                {showIfQ && (
                  <ConditionEditor q={showIfQ} cond={q.show_if.condition} onChange={c => onChange({ show_if: { ...q.show_if, condition: c } })} />
                )}
              </div>
            </div>

            <div className="flex justify-between items-center pt-1">
              <span className="text-fp-muted text-xs">{uses ? `Used by ${uses} rule${uses === 1 ? '' : 's'}/question${uses === 1 ? '' : 's'}` : 'Not used by any rule yet'}</span>
              <button onClick={onDelete} className="text-fp-muted hover:text-red-400 text-xs">Delete question</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function OptionsEditor({ q, onChange, onRename }) {
  const [adding, setAdding] = useState('')
  const add = () => {
    const v = adding.trim()
    if (!v) return
    if (q.options.some(o => o.toLowerCase() === v.toLowerCase())) return
    onChange({ options: [...q.options, v] })
    setAdding('')
  }
  return (
    <div className="text-fp-muted text-xs space-y-1.5">
      <p>Answer choices</p>
      {q.options.map((o, i) => (
        <div key={`${i}-${o}`} className="flex items-center gap-2">
          <OptionInput value={o} label={`Answer choice ${i + 1}`} others={q.options.filter((_, j) => j !== i)} onCommit={v => onRename(o, v)} />
          <button onClick={() => onChange({ options: [...q.options].map((x, j, arr) => j === i - 1 ? arr[i] : j === i ? arr[i - 1] : x) })} disabled={i === 0}
            className="text-fp-muted hover:text-fp-text disabled:opacity-30 px-1" aria-label="Move up">↑</button>
          <button onClick={() => onChange({ options: q.options.filter((_, j) => j !== i) })} className="text-fp-muted hover:text-red-400 px-1" aria-label={`Remove ${o}`}>×</button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <input id={`q-addopt-${q.question_key}`} value={adding} maxLength={200} onChange={e => setAdding(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="Add a choice and press Enter" className={inputClass} />
        <button onClick={add} disabled={!adding.trim()} className={smallBtn}>Add</button>
      </div>
      {q.options.some(o => o.includes(',')) && <p className="text-yellow-500">Avoid commas in choices: Excel rule cells split on commas.</p>}
    </div>
  )
}

// Edits locally and commits on blur/Enter, so renaming carries into rules once (not on every keystroke)
function OptionInput({ value, label, others, onCommit }) {
  const [text, setText] = useState(value)
  const commit = () => {
    const v = text.trim()
    if (!v || v === value || others.some(o => o.toLowerCase() === v.toLowerCase())) { setText(value); return }
    onCommit(v)
  }
  return (
    <input aria-label={label} value={text} maxLength={200} onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } if (e.key === 'Escape') setText(value) }}
      className={inputClass} />
  )
}

// ── Conditions ───────────────────────────────────────────────────────────────
const NUM_OPS = [['eq', 'is'], ['gte', 'is at least'], ['gt', 'is more than'], ['lte', 'is at most'], ['lt', 'is less than'], ['between', 'is between']]

function ConditionEditor({ q, cond, onChange }) {
  if (q.answer_type === 'number') {
    const op = NUM_OPS.find(([k]) => cond?.[k] != null)?.[0] || 'gte'
    const num = (v) => v === '' ? NaN : Number(v)
    const show = (n) => Number.isFinite(n) ? n : ''
    return (
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Comparison" value={op} onChange={e => {
          const k = e.target.value
          const cur = op === 'between' ? cond.between[0] : cond?.[op]
          onChange(k === 'between' ? { between: [cur ?? 1, (cur ?? 1) + 10] } : { [k]: cur ?? 1 })
        }} className={`${inputClass} !w-auto`}>
          {NUM_OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {op === 'between' ? (
          <>
            <input type="number" aria-label="From" value={show(cond.between[0])} onChange={e => onChange({ between: [num(e.target.value), cond.between[1]] })} className={`${inputClass} !w-24`} />
            <span className="text-fp-muted text-xs">and</span>
            <input type="number" aria-label="To" value={show(cond.between[1])} onChange={e => onChange({ between: [cond.between[0], num(e.target.value)] })} className={`${inputClass} !w-24`} />
          </>
        ) : (
          <input type="number" aria-label="Number" value={show(cond?.[op])} onChange={e => onChange({ [op]: num(e.target.value) })} className={`${inputClass} !w-24`} />
        )}
      </div>
    )
  }
  const many = q.answer_type === 'pick_many'
  const list = (many ? cond?.any : cond?.in) || []
  const opts = optionsOf(q)
  const stale = list.filter(v => !opts.includes(v))
  const toggle = (o) => {
    const next = list.includes(o) ? list.filter(x => x !== o) : [...list, o]
    onChange(many ? { any: next } : { in: next })
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-fp-muted text-xs">{many ? 'includes any of' : 'is'}</span>
      {opts.length === 0 && <span className="text-fp-muted text-xs italic">add answer choices to {q.question_key} first</span>}
      {opts.map(o => {
        const on = list.includes(o)
        return (
          <button key={o} type="button" onClick={() => toggle(o)} aria-pressed={on}
            className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${on ? 'bg-fp-brand text-white border-fp-brand' : 'bg-fp-inset text-fp-text border-fp-border hover:border-fp-brand/50'}`}>{o}</button>
        )
      })}
      {stale.map(o => (
        <button key={o} type="button" onClick={() => toggle(o)} title="This answer no longer exists. Click to remove it."
          className="px-2.5 py-1 rounded-lg text-xs border border-red-400 text-red-400 line-through">{o}</button>
      ))}
    </div>
  )
}

// ── Rules ────────────────────────────────────────────────────────────────────
function RulesTab({ rules, questions, catalog, catalogById, productLines, openKey, setOpenKey, problemsFor, onChange, onAdd, onDuplicate, onDelete, onMove }) {
  const [filter, setFilter] = useState('')
  const [onlyProblems, setOnlyProblems] = useState(false)
  const f = filter.trim().toLowerCase()
  const shown = rules.map((r, i) => ({ r, i })).filter(({ r }) => {
    if (onlyProblems && !problemsFor('rule', r.rule_key).length) return false
    if (!f) return true
    const p = r.product_id ? catalogById.get(r.product_id) : null
    return [r.rule_key, r.sku, r.product_line, r.message, p?.name, p?.part_number].some(x => String(x || '').toLowerCase().includes(f))
  })
  return (
    <div className="space-y-2">
      <p className="text-fp-muted text-xs">Each rule says: when these answers match, add this part (or show a warning). A rule with no conditions always runs. The same part from several rules is added up into one line.</p>
      {rules.length > 6 && (
        <div className="flex flex-wrap items-center gap-3">
          <input id="rules-filter" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find by part, product line or rule ID" className={`${inputClass} !w-72 max-w-full`} />
          <label className="text-fp-muted text-xs flex items-center gap-1.5"><input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} /> Only rules with problems</label>
        </div>
      )}
      {shown.map(({ r, i }) => (
        <RuleCard key={r.rule_key} r={r} index={i} count={rules.length} questions={questions} catalog={catalog} catalogById={catalogById} productLines={productLines}
          open={openKey === `r:${r.rule_key}`} onToggle={() => setOpenKey(openKey === `r:${r.rule_key}` ? null : `r:${r.rule_key}`)}
          problems={problemsFor('rule', r.rule_key)} onChange={patch => onChange(r.rule_key, patch)}
          onDuplicate={() => onDuplicate(r)} onDelete={() => onDelete(r)} onMove={d => onMove(i, d)} canMove={!f && !onlyProblems} />
      ))}
      {shown.length === 0 && rules.length > 0 && <p className="text-fp-muted text-sm">No rules match.</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => onAdd('add_part')} className={smallBtn}>+ Add a part</button>
        <button onClick={() => onAdd('warning')} className={smallBtn}>+ Add a warning</button>
      </div>
    </div>
  )
}

function conditionSummary(r, questions) {
  const parts = Object.entries(r.conditions || {}).filter(([, c]) => c).map(([k, c]) => {
    const q = questions.find(x => x.question_key === k)
    return `${q?.text || k} ${q?.answer_type === 'number' || c.any ? '' : 'is '}${describeCondition(c)}`
  })
  return parts.length ? `When ${parts.join(' and ')}` : 'Always'
}

function RuleCard({ r, index, count, questions, catalog, catalogById, productLines, open, onToggle, problems, onChange, onDuplicate, onDelete, onMove, canMove }) {
  const prod = r.product_id ? catalogById.get(r.product_id) : null
  const usedKeys = Object.keys(r.conditions || {})
  const free = questions.filter(q => !usedKeys.includes(q.question_key))
  const isPart = r.rule_type === 'add_part'
  const setCond = (k, c) => onChange({ conditions: { ...r.conditions, [k]: c } })
  const removeCond = (k) => { const n = { ...r.conditions }; delete n[k]; onChange({ conditions: n }) }
  return (
    <div className={`bg-fp-card border rounded-xl ${problems.length ? 'border-red-400/50' : 'border-fp-border'}`}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button onClick={onToggle} className="flex-1 min-w-0 text-left">
          <p className="text-fp-muted text-xs truncate"><span className="mr-2">{r.rule_key}</span>{conditionSummary(r, questions)}</p>
          <p className="text-fp-text text-sm truncate">
            {isPart
              ? <>→ Add <b>{describeQty(r.qty_expr, questions) || '?'}</b> × {prod ? `${prod.part_number} · ${prod.name}` : <span className="text-red-400">pick a part</span>}{r.product_line ? <span className="text-fp-muted"> · {r.product_line}</span> : ''}</>
              : <>⚠ {r.message || <span className="text-red-400">write a warning</span>}</>}
          </p>
        </button>
        {canMove && <>
          <button onClick={() => onMove(-1)} disabled={index === 0} className="text-fp-muted hover:text-fp-text disabled:opacity-30 px-1" aria-label="Move up">↑</button>
          <button onClick={() => onMove(1)} disabled={index === count - 1} className="text-fp-muted hover:text-fp-text disabled:opacity-30 px-1" aria-label="Move down">↓</button>
        </>}
        <button onClick={onToggle} className="text-fp-muted hover:text-fp-text text-xs px-1">{open ? 'Close' : 'Edit'}</button>
      </div>
      {open && (
        <div className="border-t border-fp-border px-3 py-3 space-y-4">
          {problems.map((p, i) => <p key={i} className="text-red-400 text-xs">● {p.message}</p>)}

          <div className="space-y-2">
            <p className="text-fp-text text-xs font-semibold uppercase tracking-wide">When</p>
            {usedKeys.length === 0 && <p className="text-fp-muted text-xs">No conditions: this rule always runs.</p>}
            {usedKeys.map(k => {
              const q = questions.find(x => x.question_key === k)
              return (
                <div key={k} className="flex flex-wrap items-start gap-2 bg-fp-inset/50 rounded-lg px-2 py-2">
                  <span className={`text-xs pt-1.5 max-w-[16rem] truncate ${q ? 'text-fp-text' : 'text-red-400'}`}>{q ? `${k} · ${q.text}` : `${k} (deleted)`}</span>
                  {q ? <ConditionEditor q={q} cond={r.conditions[k]} onChange={c => setCond(k, c)} /> : null}
                  <button onClick={() => removeCond(k)} className="text-fp-muted hover:text-red-400 text-xs ml-auto pt-1.5" aria-label={`Remove condition on ${k}`}>Remove</button>
                </div>
              )
            })}
            {free.length > 0 && (
              <select aria-label="Add a condition" value="" onChange={e => { const q = questions.find(x => x.question_key === e.target.value); if (q) setCond(q.question_key, defaultCondition(q)) }}
                className={`${inputClass} !w-auto max-w-full`}>
                <option value="">+ Add a condition…</option>
                {free.map(q => <option key={q.question_key} value={q.question_key}>{q.question_key} · {q.text || 'untitled'}</option>)}
              </select>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-fp-text text-xs font-semibold uppercase tracking-wide">Then</p>
            <div className="flex gap-1">
              {[['add_part', 'Add a part'], ['warning', 'Show a warning']].map(([k, l]) => (
                <button key={k} onClick={() => onChange({ rule_type: k, ...(k === 'add_part' && !r.qty_expr ? { qty_expr: '1' } : {}) })}
                  className={`px-3 py-1 rounded-lg text-xs border ${r.rule_type === k ? 'bg-fp-brand text-white border-fp-brand' : 'bg-fp-inset text-fp-text border-fp-border'}`}>{l}</button>
              ))}
            </div>
            {isPart ? (
              <>
                <ProductPicker catalog={catalog} product={prod} staleSku={!prod && r.product_id ? r.sku : ''}
                  onPick={p => onChange({ product_id: p.id, sku: p.part_number, ...(!r.product_line && p.category ? { product_line: p.category } : {}) })} />
                <QtyEditor key={r.rule_key} expr={r.qty_expr} questions={questions} onChange={e => onChange({ qty_expr: e })} />
                <label htmlFor={`r-line-${r.rule_key}`} className="block text-fp-muted text-xs">Product line (groups the results)
                  <input id={`r-line-${r.rule_key}`} list={`r-lines-${r.rule_key}`} value={r.product_line} maxLength={200} onChange={e => onChange({ product_line: e.target.value })}
                    placeholder="e.g. Commercial" className={`${inputClass} mt-1 sm:!w-72`} />
                  <datalist id={`r-lines-${r.rule_key}`}>{productLines.map(s => <option key={s} value={s} />)}</datalist>
                </label>
              </>
            ) : (
              <label htmlFor={`r-msg-${r.rule_key}`} className="block text-fp-muted text-xs">Warning the rep sees
                <textarea id={`r-msg-${r.rule_key}`} rows={2} value={r.message} maxLength={2000} onChange={e => onChange({ message: e.target.value })}
                  placeholder="e.g. More than 4 entrances needs a site survey" className={`${inputClass} mt-1`} />
              </label>
            )}
          </div>

          <div className="flex justify-end gap-3">
            <button onClick={onDuplicate} className="text-fp-muted hover:text-fp-text text-xs">Duplicate</button>
            <button onClick={onDelete} className="text-fp-muted hover:text-red-400 text-xs">Delete rule</button>
          </div>
        </div>
      )}
    </div>
  )
}

function ProductPicker({ catalog, product, staleSku, onPick }) {
  const [q, setQ] = useState('')
  const [focus, setFocus] = useState(false)
  const s = q.trim().toLowerCase()
  const hits = s ? catalog.filter(p => `${p.part_number || ''} ${p.name || ''} ${p.category || ''}`.toLowerCase().includes(s)).slice(0, 25) : []
  return (
    <div className="space-y-1.5">
      <p className="text-fp-muted text-xs">Part from your catalog</p>
      {product ? (
        <div className="flex items-center gap-2 bg-fp-inset rounded-lg px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-fp-text text-sm truncate">{product.name}</p>
            <p className="text-fp-muted text-xs truncate">{product.part_number}{product.category ? ` · ${product.category}` : ''}{product.is_subscription ? ' · subscription' : ''}</p>
          </div>
        </div>
      ) : staleSku ? (
        <p className="text-red-400 text-xs">{staleSku} is no longer in your active catalog. Pick a replacement.</p>
      ) : null}
      <div className="relative">
        <input value={q} onChange={e => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
          aria-label="Search your catalog" placeholder={product ? 'Search to change the part…' : 'Search by part number or name…'} className={inputClass} />
        {focus && s && (
          <div className="absolute z-20 left-0 right-0 mt-1 bg-fp-card border border-fp-border rounded-lg shadow-lg max-h-64 overflow-y-auto">
            {hits.length === 0 && <p className="text-fp-muted text-xs px-3 py-2">No catalog parts match "{q}".</p>}
            {hits.map(p => (
              <button key={p.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onPick(p); setQ(''); setFocus(false) }}
                className="w-full text-left px-3 py-2 hover:bg-fp-hover">
                <p className="text-fp-text text-sm truncate">{p.part_number} <span className="text-fp-muted">· {p.name}</span></p>
                {p.category && <p className="text-fp-muted text-xs truncate">{p.category}</p>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function QtyEditor({ expr, questions, onChange }) {
  const numberQs = questions.filter(q => q.answer_type === 'number')
  const [m, setM] = useState(() => qtyMode(expr))
  const set = (next) => { setM(next); onChange(qtyExpr(next)) }
  const qSelect = (value, onSel) => (
    <select aria-label="Number question" value={value || ''} onChange={e => onSel(e.target.value)} className={`${inputClass} !w-auto max-w-full`}>
      {!value && <option value="">Pick a number question…</option>}
      {numberQs.map(q => <option key={q.question_key} value={q.question_key}>{q.question_key} · {q.text || 'untitled'}</option>)}
    </select>
  )
  return (
    <div className="space-y-1.5">
      <p className="text-fp-muted text-xs">How many</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Quantity type" value={m.mode} onChange={e => {
          const mode = e.target.value, q = numberQs[0]?.question_key || ''
          set(mode === 'fixed' ? { mode, n: '1' } : mode === 'answer' ? { mode, q, mult: '1' } : mode === 'per' ? { mode, q, n: '8' } : { mode, text: expr || '' })
        }} className={`${inputClass} !w-auto`}>
          <option value="fixed">A fixed number</option>
          <option value="answer" disabled={!numberQs.length}>Based on an answer</option>
          <option value="per" disabled={!numberQs.length}>1 per N (rounded up)</option>
          <option value="formula">Formula</option>
        </select>
        {m.mode === 'fixed' && <input type="number" min="0" aria-label="Quantity" value={m.n} onChange={e => set({ ...m, n: e.target.value })} className={`${inputClass} !w-24`} />}
        {m.mode === 'answer' && <>
          <input type="number" min="0" step="any" aria-label="Multiplier" value={m.mult} onChange={e => set({ ...m, mult: e.target.value })} className={`${inputClass} !w-20`} />
          <span className="text-fp-muted text-xs">×</span>
          {qSelect(m.q, v => set({ ...m, q: v }))}
        </>}
        {m.mode === 'per' && <>
          <span className="text-fp-muted text-xs">1 per</span>
          <input type="number" min="1" aria-label="Per" value={m.n} onChange={e => set({ ...m, n: e.target.value })} className={`${inputClass} !w-20`} />
          <span className="text-fp-muted text-xs">of</span>
          {qSelect(m.q, v => set({ ...m, q: v }))}
        </>}
        {m.mode === 'formula' && (
          <input aria-label="Quantity formula" value={m.text} maxLength={500} onChange={e => set({ ...m, text: e.target.value })}
            placeholder="e.g. ROUNDUP((Q2+Q5)/8)" className={`${inputClass} !w-72 max-w-full font-mono`} />
        )}
      </div>
      {m.mode === 'formula' && <p className="text-fp-muted text-xs">Use number question IDs with + - * / ( ) and ROUNDUP( ). Results are rounded up to whole parts.</p>}
    </div>
  )
}

// ── Try it + test cases ──────────────────────────────────────────────────────
function TryIt({ questions, rules, tests, catalogById, hasErrors, onTests }) {
  const [answers, setAnswers] = useState({})
  const shown = visibleQuestions(questions, answers)
  const result = useMemo(() => { try { return evaluateWizard({ questions, rules, answers }) } catch { return { lines: [], warnings: [], fired: [] } } }, [questions, rules, answers])
  const results = useMemo(() => { try { return runTests({ questions, rules, tests }) } catch { return [] } }, [questions, rules, tests])
  const setAnswer = (k, v) => setAnswers(prev => pruneAnswers(questions, { ...prev, [k]: v }))
  const nameOf = (l) => catalogById.get(l.product_id)?.name || ''

  const saveTest = () => {
    const scenario = window.prompt('Name this test case (e.g. "Commercial, 3 doors")', '')
    if (scenario == null) return
    const key = nextKey('T', tests.map(t => t.test_key))
    onTests(prev => [...prev, { test_key: key, scenario: scenario.trim().slice(0, 1000), answers, expected: result.lines.map(l => ({ sku: l.sku, qty: l.qty })) }])
  }

  return (
    <div className="space-y-5">
      <p className="text-fp-muted text-xs">Answer like a rep would and watch the parts list update. Save an answer set as a test case so you'll know if a later change breaks it.</p>
      {hasErrors && <p className="text-yellow-500 text-xs">Some rules have problems, so results may be incomplete.</p>}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="space-y-4">
          {shown.length === 0 && <p className="text-fp-muted text-sm">Add questions first.</p>}
          {shown.map(q => <QuestionField key={q.question_key} q={q} value={answers[q.question_key]} onChange={v => setAnswer(q.question_key, v)} />)}
          {shown.length > 0 && <button onClick={() => setAnswers({})} className="text-fp-muted hover:text-fp-text text-xs">Clear answers</button>}
        </div>
        <div className="space-y-3">
          <p className="text-fp-text text-xs font-semibold uppercase tracking-wide">Parts list</p>
          {result.warnings.map(w => <div key={w.rule_key} className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-3 py-2 text-xs text-yellow-500">⚠ {w.message}</div>)}
          {result.lines.length === 0 ? <p className="text-fp-muted text-sm">No parts yet.</p> : (
            <div className="border border-fp-border rounded-xl divide-y divide-fp-border/60">
              {result.lines.map(l => (
                <div key={l.product_id || l.sku} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-fp-text text-sm truncate">{l.sku} <span className="text-fp-muted">· {nameOf(l)}</span></p>
                    <p className="text-fp-muted text-xs truncate">{l.product_line || 'Other'} · from {l.rule_keys.join(', ')}</p>
                  </div>
                  <span className="text-fp-text text-sm tabular-nums">× {l.qty}</span>
                </div>
              ))}
            </div>
          )}
          <button onClick={saveTest} disabled={!Object.keys(answers).length} className={smallBtn}>Save as test case</button>
        </div>
      </div>

      {tests.length > 0 && (
        <div className="space-y-2">
          <p className="text-fp-text text-xs font-semibold uppercase tracking-wide">Test cases · {results.filter(r => r.pass).length}/{tests.length} pass</p>
          {tests.map(t => {
            const r = results.find(x => x.test_key === t.test_key)
            return (
              <div key={t.test_key} className="flex flex-wrap items-center gap-3 bg-fp-card border border-fp-border rounded-lg px-3 py-2">
                <span className={`text-xs font-semibold ${r?.pass ? 'text-green-500' : 'text-red-400'}`}>{r?.pass ? '✓ Pass' : '✗ Fail'}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-fp-text text-sm truncate">{t.test_key}{t.scenario ? ` · ${t.scenario}` : ''}</p>
                  {r && !r.pass && <p className="text-red-400 text-xs">{r.diffs.map(d => `${d.sku.toUpperCase()}: expected ${d.expected}, got ${d.actual}`).join('; ')}</p>}
                </div>
                <button onClick={() => setAnswers(pruneAnswers(questions, t.answers))} className="text-fp-muted hover:text-fp-text text-xs">Load answers</button>
                {r && !r.pass && (
                  <button onClick={() => {
                    if (!window.confirm(`Accept the current result as correct for ${t.test_key}?`)) return
                    const { lines } = evaluateWizard({ questions, rules, answers: pruneAnswers(questions, t.answers) })
                    onTests(prev => prev.map(x => x.test_key === t.test_key ? { ...x, expected: lines.map(l => ({ sku: l.sku, qty: l.qty })) } : x))
                  }} className="text-fp-muted hover:text-fp-text text-xs">Accept new result</button>
                )}
                <button onClick={() => { if (window.confirm(`Delete test ${t.test_key}?`)) onTests(prev => prev.filter(x => x.test_key !== t.test_key)) }}
                  className="text-fp-muted hover:text-red-400 text-xs">Delete</button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
