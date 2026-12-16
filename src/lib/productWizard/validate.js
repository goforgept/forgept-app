// Product Wizard: validate a definition built in the in-app editor (same rules as the Excel import).
// Pure, so it's unit-testable. Errors block publishing; warnings don't.
//   questions / rules / tests use the same shapes as the wizard_* rows (see engine.js).

import { parseQty, qtyRefs } from './expr.js'
import { optionsOf, canonicalOption } from './conditions.js'
import { runTests } from './engine.js'

const NUMBER_KEYS = ['eq', 'gt', 'gte', 'lt', 'lte']

/** Problems with one stored condition against question q (null = fine). */
export function conditionProblem(cond, q) {
  if (!cond) return null
  if (!q) return 'refers to a question that no longer exists'
  if (q.answer_type === 'number') {
    if (cond.between) {
      const [lo, hi] = cond.between
      return Number.isFinite(lo) && Number.isFinite(hi) ? null : 'needs two numbers'
    }
    const k = NUMBER_KEYS.find(x => cond[x] != null)
    if (!k) return 'needs a number condition'
    return Number.isFinite(cond[k]) ? null : 'needs a number'
  }
  const list = cond.in || cond.any
  if (!Array.isArray(list) || !list.length) return 'pick at least one answer'
  const missing = list.filter(o => canonicalOption(q, o) == null)
  if (missing.length) return `"${missing.join('", "')}" is no longer an answer to ${q.question_key}`
  return null
}

/**
 * validateDefinition({ questions, rules, tests }, catalogById) →
 *   { errors:[{where, message, ref}], warnings:[...], testResults }
 * ref = { kind: 'question'|'rule'|'test', key } so the editor can point at the item.
 */
export function validateDefinition({ questions = [], rules = [], tests = [] }, catalogById = new Map()) {
  const errors = [], warnings = []
  const qByKey = Object.fromEntries(questions.map(q => [q.question_key, q]))
  const order = Object.fromEntries(questions.map((q, i) => [q.question_key, i]))
  const used = new Set()

  if (!questions.length) errors.push({ where: 'Questions', message: 'Add at least one question', ref: null })
  questions.forEach(q => {
    const ref = { kind: 'question', key: q.question_key }
    const where = `${q.question_key}${q.text ? ` "${q.text.slice(0, 40)}"` : ''}`
    if (!String(q.text || '').trim()) errors.push({ where, message: 'Question text is blank', ref })
    const isPick = q.answer_type === 'pick_one' || q.answer_type === 'pick_many'
    if (isPick && !(q.options || []).length) errors.push({ where, message: 'Add at least one answer choice', ref })
    if (isPick) {
      const seen = new Set()
      for (const o of q.options || []) {
        const k = String(o).trim().toLowerCase()
        if (!k) errors.push({ where, message: 'An answer choice is blank', ref })
        else if (seen.has(k)) errors.push({ where, message: `Answer choice "${o}" is listed twice`, ref })
        seen.add(k)
      }
    }
    if (q.show_if?.question) {
      used.add(q.show_if.question)
      const target = qByKey[q.show_if.question]
      if (!target) errors.push({ where, message: `"Show only if" uses ${q.show_if.question}, which no longer exists`, ref })
      else if (order[target.question_key] >= order[q.question_key]) errors.push({ where, message: `"Show only if" must use an earlier question (${target.question_key} comes after)`, ref })
      else {
        const p = conditionProblem(q.show_if.condition, target)
        if (p) errors.push({ where, message: `"Show only if": ${p}`, ref })
      }
    }
  })

  if (!rules.some(r => r.rule_type === 'add_part')) errors.push({ where: 'Rules', message: 'Add at least one rule that adds a part', ref: null })
  rules.forEach(r => {
    const ref = { kind: 'rule', key: r.rule_key }
    const where = `Rule ${r.rule_key}`
    for (const [k, cond] of Object.entries(r.conditions || {})) {
      if (!cond) continue
      used.add(k)
      const p = conditionProblem(cond, qByKey[k])
      if (p) errors.push({ where, message: `${k}: ${p}`, ref })
    }
    if (r.rule_type === 'add_part') {
      if (!r.product_id) errors.push({ where, message: 'Pick a part from your catalog', ref })
      else if (catalogById.size && !catalogById.has(r.product_id)) errors.push({ where, message: `Part ${r.sku || ''} is no longer in your active catalog`.replace('  ', ' '), ref })
      if (!String(r.qty_expr || '').trim()) errors.push({ where, message: 'Quantity is blank', ref })
      else {
        try {
          for (const k of qtyRefs(parseQty(r.qty_expr))) {
            used.add(k)
            if (!qByKey[k]) errors.push({ where, message: `Quantity uses ${k}, which no longer exists`, ref })
            else if (qByKey[k].answer_type !== 'number') errors.push({ where, message: `Quantity uses ${k}, which isn't a number question`, ref })
          }
        } catch (e) { errors.push({ where, message: `Quantity "${r.qty_expr}": ${e.message}`, ref }) }
      }
    } else if (!String(r.message || '').trim()) {
      errors.push({ where, message: 'Warning message is blank', ref })
    }
  })

  questions.filter(q => !used.has(q.question_key))
    .forEach(q => warnings.push({ where: q.question_key, message: `${q.question_key} isn't used by any rule yet`, ref: { kind: 'question', key: q.question_key } }))

  const testResults = errors.length ? [] : runTests({ questions, rules, tests })
  testResults.filter(t => !t.pass).forEach(t => warnings.push({
    where: `Test ${t.test_key}`, ref: { kind: 'test', key: t.test_key },
    message: 'Failed: ' + t.diffs.map(d => `${d.sku.toUpperCase()} expected ${d.expected}, got ${d.actual}`).join('; '),
  }))
  return { errors, warnings, testResults }
}

/** Answers that no longer fit the questions (for showing stale test cases). */
export function staleAnswers(answers, questions) {
  const qByKey = Object.fromEntries(questions.map(q => [q.question_key, q]))
  return Object.entries(answers || {}).filter(([k, v]) => {
    const q = qByKey[k]
    if (!q) return true
    if (q.answer_type === 'number') return !Number.isFinite(Number(v))
    const vals = Array.isArray(v) ? v : [v]
    return vals.some(x => !optionsOf(q).includes(x))
  }).map(([k]) => k)
}

// ── Quantity helpers for the editor's "how many" picker ──────────────────────
/** Parse a qty_expr into an editor mode: fixed | answer | per | formula. */
export function qtyMode(expr) {
  const s = String(expr ?? '').trim()
  let m
  if (!s || /^\d+(\.\d+)?$/.test(s)) return { mode: 'fixed', n: s || '1' }
  if ((m = /^(Q\d{1,4})$/i.exec(s))) return { mode: 'answer', q: m[1].toUpperCase(), mult: '1' }
  if ((m = /^(Q\d{1,4})\s*\*\s*(\d+(?:\.\d+)?)$/i.exec(s)) || (m = /^(\d+(?:\.\d+)?)\s*\*\s*(Q\d{1,4})$/i.exec(s))) {
    const [q, mult] = /^Q/i.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]
    return { mode: 'answer', q: q.toUpperCase(), mult }
  }
  if ((m = /^ROUNDUP\(\s*(Q\d{1,4})\s*\/\s*(\d+(?:\.\d+)?)\s*\)$/i.exec(s))) return { mode: 'per', q: m[1].toUpperCase(), n: m[2] }
  return { mode: 'formula', text: s }
}

/** Build a qty_expr from an editor mode. */
export function qtyExpr(m) {
  if (m.mode === 'fixed') return String(m.n ?? '').trim()
  if (m.mode === 'answer') return !m.q ? '' : (!m.mult || Number(m.mult) === 1 ? m.q : `${m.q}*${m.mult}`)
  if (m.mode === 'per') return m.q && m.n ? `ROUNDUP(${m.q}/${m.n})` : ''
  return String(m.text ?? '').trim()
}

/** Plain-English quantity, e.g. "1 per 8 of Entrances (rounded up)". */
export function describeQty(expr, questions) {
  const name = (k) => questions.find(q => q.question_key === k)?.text || k
  const m = qtyMode(expr)
  if (m.mode === 'fixed') return m.n
  if (m.mode === 'answer') return `${Number(m.mult) === 1 ? '' : `${m.mult} × `}answer to "${name(m.q)}"`
  if (m.mode === 'per') return `1 per ${m.n} of "${name(m.q)}" (rounded up)`
  return `= ${m.text}`
}
