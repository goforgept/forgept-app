import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabase'
import { fetchWizards, fetchVersionDefinition } from '../../lib/productWizard/api'
import { visibleQuestions, pruneAnswers, missingRequired, evaluateWizard } from '../../lib/productWizard/engine'
import { optionsOf, describeCondition, isAnswered } from '../../lib/productWizard/conditions'
import { priceCatalogProduct, subscriptionLineFields, termLabel } from '../../lib/pricingTiers'

const fmt = (n) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const inputClass = 'bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'

/**
 * Rep side of the Product Wizard (manufacturers): pick a published wizard, answer its questions section by
 * section, review the parts it builds (priced at the proposal's partner tier), then add them to the BOM.
 * onAdd(lines, run) puts the lines into the BOM editor and records the run.
 */
export default function ProductWizardModal({ orgId, proposalId, tier, extraPoints = 0, manufacturerName = '', onAdd, onClose }) {
  const [stage, setStage] = useState('loading') // loading | pick | questions | results
  const [error, setError] = useState(null)
  const [wizards, setWizards] = useState([])
  const [lastRun, setLastRun] = useState(null)
  const [active, setActive] = useState(null) // { wizard, version, questions, rules }
  const [answers, setAnswers] = useState({})
  const [step, setStep] = useState(0)
  const [showErrors, setShowErrors] = useState(false)
  const [result, setResult] = useState(null) // { lines:[...priced], warnings, fired }
  const [edits, setEdits] = useState({}) // key → { qty } | { removed: true }

  const open = async (wizard, versionId, prefill) => {
    setStage('loading'); setError(null)
    try {
      const def = await fetchVersionDefinition(versionId)
      setActive({ wizard, versionId, ...def })
      setAnswers(pruneAnswers(def.questions, prefill || {}))
      setStep(0); setShowErrors(false); setResult(null); setEdits({})
      setStage('questions')
    } catch (e) { setError(e.message); setStage('pick') }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [all, runs] = await Promise.all([
          fetchWizards(orgId),
          supabase.from('wizard_runs').select('version_id, answers, created_at').eq('proposal_id', proposalId).order('created_at', { ascending: false }).limit(1),
        ])
        if (cancelled) return
        const live = all.map(w => ({ ...w, published: w.versions.find(v => v.status === 'published') })).filter(w => w.published)
        setWizards(live)
        setLastRun(runs.data?.[0] || null)
        setStage(live.length === 1 && !runs.data?.[0] ? 'opening' : 'pick')
        if (live.length === 1 && !runs.data?.[0]) open(live[0], live[0].published.id, {})
      } catch (e) { if (!cancelled) { setError(e.message); setStage('pick') } }
    })()
    return () => { cancelled = true }
  }, [orgId, proposalId])

  // Sections of the currently visible questions, in order
  const sections = useMemo(() => {
    if (!active) return []
    const out = []
    for (const q of visibleQuestions(active.questions, answers)) {
      const name = q.section || 'Questions'
      let s = out.find(x => x.name === name)
      if (!s) out.push(s = { name, questions: [] })
      s.questions.push(q)
    }
    return out
  }, [active, answers])
  const current = sections[Math.min(step, Math.max(0, sections.length - 1))]

  const setAnswer = (key, value) => setAnswers(prev => pruneAnswers(active.questions, { ...prev, [key]: value }))

  const next = async () => {
    const missing = (current?.questions || []).filter(q => q.required && !isAnswered(q, answers[q.question_key]))
    if (missing.length) { setShowErrors(true); return }
    setShowErrors(false)
    if (step < sections.length - 1) { setStep(step + 1); return }
    if (missingRequired(active.questions, answers).length) { setShowErrors(true); return }
    await buildResults()
  }

  const buildResults = async () => {
    setStage('loading')
    try {
      const res = evaluateWizard({ questions: active.questions, rules: active.rules, answers })
      const ids = [...new Set(res.lines.map(l => l.product_id).filter(Boolean))]
      const skus = [...new Set(res.lines.filter(l => !l.product_id && l.sku).map(l => l.sku))]
      const products = []
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await supabase.from('products').select('*').eq('org_id', orgId).in('id', ids.slice(i, i + 150))
        if (error) throw error
        products.push(...(data || []))
      }
      if (skus.length) {
        const { data } = await supabase.from('products').select('*').eq('org_id', orgId).eq('active', true).in('part_number', skus)
        products.push(...(data || []))
      }
      const byId = new Map(products.map(p => [p.id, p]))
      const bySku = new Map(products.map(p => [String(p.part_number || '').trim().toLowerCase(), p]))
      const rulesByKey = Object.fromEntries(active.rules.map(r => [r.rule_key, r]))
      const lines = res.lines.map((l, i) => {
        const prod = (l.product_id && byId.get(l.product_id)) || bySku.get(String(l.sku || '').trim().toLowerCase()) || null
        const priced = prod ? priceCatalogProduct(prod, tier, extraPoints) : null
        return { ...l, key: `${l.product_id || l.sku}-${i}`, product: prod, priced, why: l.rule_keys.map(k => rulesByKey[k]).filter(Boolean) }
      })
      setResult({ ...res, lines })
      setEdits({})
      setStage('results')
    } catch (e) { setError(e.message); setStage('questions') }
  }

  const qtyOf = (l) => edits[l.key]?.qty ?? l.qty
  const kept = (result?.lines || []).filter(l => !edits[l.key]?.removed && (parseFloat(qtyOf(l)) || 0) > 0)
  const total = kept.reduce((s, l) => s + (parseFloat(l.priced?.customer_price_unit) || 0) * (parseFloat(qtyOf(l)) || 0), 0)

  const add = () => {
    const lines = kept.map(l => {
      const p = l.product, pr = l.priced, qty = String(Math.ceil(parseFloat(qtyOf(l)) || 0))
      const unitPrice = pr?.customer_price_unit || ''
      return {
        proposal_id: proposalId, item_name: p?.name || l.sku, manufacturer: manufacturerName, part_number_sku: p?.part_number || l.sku || '',
        quantity: qty, unit: p?.unit || 'ea', category: p?.category || '', vendor: '',
        your_cost_unit: pr?.your_cost_unit || '', markup_percent: pr?.markup_percent || '0',
        customer_price_unit: unitPrice, customer_price_total: unitPrice ? ((parseFloat(unitPrice) || 0) * (parseFloat(qty) || 0)).toFixed(2) : '',
        msrp_unit: pr?.msrp_unit || '', pricing_status: pr?.pricing_status || 'Needs Pricing',
        ...subscriptionLineFields(pr),
      }
    })
    const overrides = {}
    for (const l of result.lines) {
      const e = edits[l.key]
      if (e?.removed) overrides[l.sku] = { removed: true, qty: l.qty }
      else if (e?.qty != null && Number(e.qty) !== l.qty) overrides[l.sku] = { from: l.qty, to: Number(e.qty) || 0 }
    }
    onAdd(lines, {
      version_id: active.versionId,
      answers,
      result: { lines: result.lines.map(l => ({ product_id: l.product_id, sku: l.sku, qty: l.qty, product_line: l.product_line, rule_keys: l.rule_keys })), warnings: result.warnings, fired: result.fired },
      overrides,
    })
  }

  // Group results by product line
  const groups = useMemo(() => {
    const out = []
    for (const l of result?.lines || []) {
      const name = l.product_line || 'Other'
      let g = out.find(x => x.name === name)
      if (!g) out.push(g = { name, lines: [] })
      g.lines.push(l)
    }
    return out
  }, [result])

  const qText = (key) => active?.questions.find(q => q.question_key === key)?.text || key
  const lastRunWizard = lastRun && wizards.find(w => w.versions.some(v => v.id === lastRun.version_id))

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
      <div className="bg-fp-card rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col">
        <div className="flex justify-between items-start px-6 py-4 border-b border-fp-border">
          <div>
            <h3 className="text-fp-text font-bold text-lg">{active ? active.wizard.name : 'Product Wizard'}</h3>
            <p className="text-fp-muted text-xs">
              {stage === 'questions' && sections.length > 1 ? `Step ${step + 1} of ${sections.length} · ${current?.name}` : stage === 'results' ? 'Review the parts, then add them to the BOM' : 'Answer a few questions to build the parts list'}
              {tier && stage === 'results' ? ` · priced at ${tier.name}${extraPoints ? ` + ${extraPoints} pts` : ''}` : ''}
            </p>
          </div>
          <button onClick={onClose} className="text-fp-muted hover:text-fp-text text-xl leading-none" aria-label="Close">×</button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {error && <p className="text-red-400 text-sm mb-3">{error}</p>}

          {(stage === 'loading' || stage === 'opening') && <p className="text-fp-muted text-sm">Loading…</p>}

          {stage === 'pick' && (
            wizards.length === 0 ? (
              <p className="text-fp-muted text-sm">No published wizards yet. An admin can upload and publish one in Settings → Product Wizards.</p>
            ) : (
              <div className="space-y-2">
                {lastRunWizard && (
                  <button onClick={() => open(lastRunWizard, lastRunWizard.published.id, lastRun.answers)}
                    className="w-full text-left bg-fp-inset hover:bg-fp-hover rounded-xl px-4 py-3 transition-colors">
                    <p className="text-fp-text text-sm font-semibold">↻ Re-run {lastRunWizard.name}</p>
                    <p className="text-fp-muted text-xs">Starts with the answers used on {new Date(lastRun.created_at).toLocaleDateString()}</p>
                  </button>
                )}
                {wizards.map(w => (
                  <button key={w.id} onClick={() => open(w, w.published.id, {})}
                    className="w-full text-left border border-fp-border hover:border-fp-brand/50 rounded-xl px-4 py-3 transition-colors">
                    <p className="text-fp-text text-sm font-semibold">{w.name}</p>
                    {w.product_category && <p className="text-fp-muted text-xs">{w.product_category}</p>}
                  </button>
                ))}
              </div>
            )
          )}

          {stage === 'questions' && current && (
            <div className="space-y-5">
              {current.questions.map(q => (
                <QuestionField key={q.question_key} q={q} value={answers[q.question_key]} onChange={v => setAnswer(q.question_key, v)}
                  invalid={showErrors && q.required && !isAnswered(q, answers[q.question_key])} />
              ))}
            </div>
          )}

          {stage === 'results' && result && (
            <div className="space-y-4">
              {result.warnings.map(w => (
                <div key={w.rule_key} className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-3 py-2 text-sm text-yellow-500">⚠ {w.message}</div>
              ))}
              {result.lines.length === 0 && <p className="text-fp-muted text-sm">These answers don't add any parts.</p>}
              {groups.map(g => (
                <div key={g.name}>
                  <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-1.5">{g.name}</p>
                  <div className="divide-y divide-fp-border/60 border border-fp-border rounded-xl">
                    {g.lines.map(l => {
                      const removed = edits[l.key]?.removed
                      const unit = parseFloat(l.priced?.customer_price_unit) || 0
                      const why = l.why.map(r => {
                        const conds = Object.entries(r.conditions || {}).filter(([, c]) => c).map(([k, c]) => `${qText(k)}: ${describeCondition(c)}`)
                        return `${r.rule_key}${conds.length ? ` — ${conds.join('; ')}` : ' — always'} (qty ${r.qty_expr})`
                      }).join('\n')
                      return (
                        <div key={l.key} className={`flex items-center gap-3 px-3 py-2.5 ${removed ? 'opacity-40' : ''}`}>
                          <div className="flex-1 min-w-0">
                            <p className="text-fp-text text-sm font-medium truncate">{l.product?.name || l.sku}</p>
                            <p className="text-fp-muted text-xs truncate">
                              {l.product?.part_number || l.sku}
                              {l.priced?.term_months ? ` · ${termLabel(l.priced.term_months)} subscription` : ''}
                              {!l.product && <span className="text-red-400"> · not in catalog — needs pricing</span>}
                              <span className="ml-2 underline decoration-dotted cursor-help" title={why}>why?</span>
                            </p>
                          </div>
                          <input type="number" min="0" step="1" aria-label={`Quantity for ${l.sku}`} disabled={removed}
                            value={qtyOf(l)} onChange={e => setEdits(prev => ({ ...prev, [l.key]: { qty: e.target.value } }))}
                            className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-sm text-right tabular-nums focus:outline-none focus:border-fp-brand" />
                          <span className="w-24 text-right text-fp-text text-sm tabular-nums">{unit ? fmt(unit * (parseFloat(qtyOf(l)) || 0)) : '—'}</span>
                          <button onClick={() => setEdits(prev => ({ ...prev, [l.key]: removed ? {} : { removed: true } }))}
                            className="text-fp-muted hover:text-red-400 text-xs w-12 text-right">{removed ? 'Undo' : 'Remove'}</button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-fp-border">
          {stage === 'questions' ? (
            <>
              <button onClick={() => step > 0 ? setStep(step - 1) : (wizards.length > 1 || lastRun ? setStage('pick') : onClose())}
                className="text-fp-muted hover:text-fp-text text-sm">← Back</button>
              <div className="flex items-center gap-3">
                {showErrors && <span className="text-red-400 text-xs">Answer the required questions</span>}
                <button onClick={next} className="bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                  {step < sections.length - 1 ? 'Next' : 'See parts list'}
                </button>
              </div>
            </>
          ) : stage === 'results' ? (
            <>
              <button onClick={() => { setStage('questions'); setStep(Math.max(0, sections.length - 1)) }} className="text-fp-muted hover:text-fp-text text-sm">← Change answers</button>
              <div className="flex items-center gap-3">
                <span className="text-fp-text text-sm tabular-nums">{kept.length} item{kept.length === 1 ? '' : 's'} · {fmt(total)}</span>
                <button onClick={add} disabled={!kept.length}
                  className="bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">Add to proposal</button>
              </div>
            </>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  )
}

export function QuestionField({ q, value, onChange, invalid }) {
  const id = `wiz-${q.question_key}`
  const opts = optionsOf(q)
  return (
    <div>
      <label htmlFor={id} className="block text-fp-text text-sm font-medium">
        {q.text}{q.required && <span className="text-[#C8622A]"> *</span>}
      </label>
      {q.help_text && <p className="text-fp-muted text-xs mt-0.5">{q.help_text}</p>}
      <div className="mt-2">
        {q.answer_type === 'number' && (
          <input id={id} type="number" min="0" step="any" inputMode="decimal" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? '' : e.target.value)}
            className={`${inputClass} w-32 ${invalid ? 'border-red-400' : ''}`} />
        )}
        {(q.answer_type === 'pick_one' || q.answer_type === 'yes_no') && (
          <div id={id} role="radiogroup" className="flex flex-wrap gap-2">
            {opts.map(o => (
              <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(value === o ? '' : o)}
                className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${value === o ? 'bg-fp-brand text-white border-fp-brand' : `bg-fp-inset text-fp-text ${invalid ? 'border-red-400' : 'border-fp-border'} hover:border-fp-brand/50`}`}>
                {o}
              </button>
            ))}
          </div>
        )}
        {q.answer_type === 'pick_many' && (
          <div id={id} className="flex flex-wrap gap-2">
            {opts.map(o => {
              const on = Array.isArray(value) && value.includes(o)
              return (
                <button key={o} type="button" role="checkbox" aria-checked={on}
                  onClick={() => onChange(on ? value.filter(x => x !== o) : [...(Array.isArray(value) ? value : []), o])}
                  className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${on ? 'bg-fp-brand text-white border-fp-brand' : `bg-fp-inset text-fp-text ${invalid ? 'border-red-400' : 'border-fp-border'} hover:border-fp-brand/50`}`}>
                  {on ? '✓ ' : ''}{o}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
