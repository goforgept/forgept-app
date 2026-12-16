// Product Wizard engine — deterministic, pure (no Supabase / DOM), so it's unit-testable and reusable.
//
// Shapes (same as the wizard_questions / wizard_rules / wizard_tests rows):
//   question: { question_key:'Q1', sort_order, section, text, answer_type, required, options:[], show_if:{question,condition}|null, help_text }
//   rule:     { rule_key:'R001', sort_order, rule_type:'add_part'|'warning', product_line, product_id, sku, qty_expr, message, conditions:{Q1:cond} }
//   answers:  { Q1:'Multi-tenant', Q2:2, Q6:['Access control'] }   (Pick Many = array)

import { parseQty, evalQty, snap } from './expr.js'
import { evalCondition, canonicalOption, isAnswered } from './conditions.js'

const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)

/** Questions currently shown, in order. A question is hidden if its show-if question is hidden or doesn't match. */
export function visibleQuestions(questions, answers = {}) {
  const sorted = [...(questions || [])].sort(byOrder)
  const byKey = Object.fromEntries(sorted.map(q => [q.question_key, q]))
  const visible = new Set()
  const out = []
  for (const q of sorted) {
    const si = q.show_if
    if (si && si.question) {
      const ref = byKey[si.question]
      if (!ref || !visible.has(ref.question_key) || !evalCondition(si.condition, answers[ref.question_key], ref)) continue
    }
    visible.add(q.question_key)
    out.push(q)
  }
  return out
}

/** Answers with hidden questions cleared (call after every change so hidden answers never linger). */
export function pruneAnswers(questions, answers = {}) {
  const keep = new Set(visibleQuestions(questions, answers).map(q => q.question_key))
  return Object.fromEntries(Object.entries(answers).filter(([k]) => keep.has(k)))
}

/** Required visible questions that are still unanswered. */
export function missingRequired(questions, answers = {}) {
  return visibleQuestions(questions, answers).filter(q => q.required && !isAnswered(q, answers[q.question_key]))
}

const skuKey = (r) => r.product_id ? `id:${r.product_id}` : `sku:${String(r.sku || '').trim().toLowerCase()}`

/**
 * Evaluate every rule. A rule fires when all its conditions are true (blank = any). Conditions on unanswered
 * or hidden questions are false. Matching add_part rules contribute qty; the same SKU is summed into one line.
 */
export function evaluateWizard({ questions, rules, answers = {} }) {
  const qByKey = Object.fromEntries((questions || []).map(q => [q.question_key, q]))
  const visible = new Set(visibleQuestions(questions, answers).map(q => q.question_key))
  const numberOf = (key) => {
    const q = qByKey[key]
    if (!q || q.answer_type !== 'number' || !visible.has(key)) return 0
    const n = Number(answers[key])
    return Number.isFinite(n) ? n : 0
  }

  const linesByKey = new Map()
  const warnings = []
  const fired = []
  for (const rule of [...(rules || [])].sort(byOrder)) {
    const conds = Object.entries(rule.conditions || {})
    const match = conds.every(([key, cond]) => {
      if (!cond) return true
      const q = qByKey[key]
      return !!q && visible.has(key) && evalCondition(cond, answers[key], q)
    })
    if (!match) continue

    if (rule.rule_type === 'warning') {
      fired.push(rule.rule_key)
      if (rule.message) warnings.push({ rule_key: rule.rule_key, message: rule.message })
      continue
    }
    let qty
    try { qty = evalQty(parseQty(rule.qty_expr), numberOf) } catch { continue }
    qty = Math.ceil(snap(qty))
    if (!(qty > 0)) continue
    fired.push(rule.rule_key)
    const k = skuKey(rule)
    const line = linesByKey.get(k)
    if (line) { line.qty += qty; line.rule_keys.push(rule.rule_key) }
    else linesByKey.set(k, { product_id: rule.product_id || null, sku: rule.sku, qty, product_line: rule.product_line || '', rule_keys: [rule.rule_key] })
  }
  // Map keeps insertion order = sort_order of each SKU's first contributing rule
  return { lines: [...linesByKey.values()], warnings, fired }
}

/**
 * Parse a Test Cases "Answers" cell: "Q1=Multi-tenant; Q2=2; Q6=Access control, Mobile app".
 * Values are canonicalized against the questions; unknown questions/options are returned in errors.
 */
export function parseAnswerString(text, questions) {
  const qByKey = Object.fromEntries((questions || []).map(q => [q.question_key.toUpperCase(), q]))
  const answers = {}
  const errors = []
  for (const part of String(text ?? '').split(';').map(s => s.trim()).filter(Boolean)) {
    const eq = part.indexOf('=')
    if (eq < 1) { errors.push(`"${part}" should look like Q1=Answer`); continue }
    const key = part.slice(0, eq).trim().toUpperCase()
    const raw = part.slice(eq + 1).trim()
    const q = qByKey[key]
    if (!q) { errors.push(`${key} isn't a question`); continue }
    if (q.answer_type === 'number') {
      const n = Number(raw)
      if (!Number.isFinite(n)) { errors.push(`${key}: "${raw}" isn't a number`); continue }
      answers[q.question_key] = n
    } else if (q.answer_type === 'pick_many') {
      const vals = raw.split(',').map(s => s.trim()).filter(Boolean)
      const canon = vals.map(v => canonicalOption(q, v))
      vals.forEach((v, i) => { if (canon[i] == null) errors.push(`${key}: "${v}" isn't an option`) })
      answers[q.question_key] = canon.filter(c => c != null)
    } else {
      const c = canonicalOption(q, raw)
      if (c == null) errors.push(`${key}: "${raw}" isn't an option`)
      else answers[q.question_key] = c
    }
  }
  return { answers, errors }
}

/**
 * Run test cases. test: { test_key, scenario, answers:{…}, expected:[{sku, qty}] }.
 * Returns [{ test_key, pass, diffs:[{sku, expected, actual}] }] — parts compared by SKU (case-insensitive).
 */
export function runTests({ questions, rules, tests }) {
  return (tests || []).map(t => {
    const { lines } = evaluateWizard({ questions, rules, answers: pruneAnswers(questions, t.answers || {}) })
    const actual = new Map()
    lines.forEach(l => { const k = String(l.sku || '').trim().toLowerCase(); actual.set(k, (actual.get(k) || 0) + l.qty) })
    const expected = new Map()
    ;(t.expected || []).forEach(e => { const k = String(e.sku || '').trim().toLowerCase(); expected.set(k, (expected.get(k) || 0) + (Number(e.qty) || 0)) })
    const diffs = []
    for (const [k, qty] of expected) if (actual.get(k) !== qty) diffs.push({ sku: k, expected: qty, actual: actual.get(k) ?? 0 })
    for (const [k, qty] of actual) if (!expected.has(k)) diffs.push({ sku: k, expected: 0, actual: qty })
    return { test_key: t.test_key, scenario: t.scenario || '', pass: diffs.length === 0, diffs }
  })
}
