// Product Wizard conditions: one rule cell / show-if cell, parsed against the question it refers to.
//   Pick One / Yes-No:  "Commercial, Multi-tenant"  → { in: [...] }   (answer is any listed)
//   Pick Many:          "Access control"            → { any: [...] }  (any listed option selected)
//   Number:             "5" ">4" ">=10" "<8" "<=3" "1-24" → { eq } { gt } { gte } { lt } { lte } { between: [lo, hi] }
// Options match case-insensitively (trimmed) and are stored as the question's canonical option text.

import { WizardParseError } from './expr.js'

export const ANSWER_TYPES = ['pick_one', 'pick_many', 'number', 'yes_no']

/** The options a question offers (Yes/No questions always have Yes and No). */
export function optionsOf(q) {
  if (q?.answer_type === 'yes_no') return ['Yes', 'No']
  return Array.isArray(q?.options) ? q.options : []
}

const norm = (s) => String(s ?? '').trim().toLowerCase()

/** Canonical option text for a value, or null if the question has no such option. */
export function canonicalOption(q, value) {
  const v = norm(value)
  return optionsOf(q).find(o => norm(o) === v) ?? null
}

const NUM = String.raw`-?\d+(?:\.\d+)?`
const CMP = new RegExp(`^(>=|<=|>|<|=)?\\s*(${NUM})$`)
const RANGE = new RegExp(`^(${NUM})\\s*-\\s*(${NUM})$`)

/** Parse one condition cell for question q. Returns null for a blank cell (= any answer). Throws on bad input. */
export function parseCondition(cellText, q) {
  const text = String(cellText ?? '').trim()
  if (!text) return null
  if (!q) throw new WizardParseError('Condition refers to a question that does not exist')
  if (q.answer_type === 'number') {
    const range = RANGE.exec(text)
    if (range) {
      const lo = parseFloat(range[1]), hi = parseFloat(range[2])
      return { between: [Math.min(lo, hi), Math.max(lo, hi)] }
    }
    const cmp = CMP.exec(text)
    if (cmp) {
      const n = parseFloat(cmp[2])
      return ({ '>': { gt: n }, '>=': { gte: n }, '<': { lt: n }, '<=': { lte: n } })[cmp[1]] || { eq: n }
    }
    throw new WizardParseError(`"${text}" isn't a number condition (use 5, >4, >=10, <8, <=3 or 1-24)`)
  }
  const values = text.split(',').map(s => s.trim()).filter(Boolean)
  const canon = []
  for (const v of values) {
    const c = canonicalOption(q, v)
    if (c == null) throw new WizardParseError(`"${v}" isn't an option of ${q.question_key}`)
    if (!canon.includes(c)) canon.push(c)
  }
  if (!canon.length) throw new WizardParseError('Condition is empty')
  return q.answer_type === 'pick_many' ? { any: canon } : { in: canon }
}

/** Is a value "answered"? (empty string / empty list / null are not) */
export function isAnswered(q, value) {
  if (value == null) return false
  if (q?.answer_type === 'pick_many') return Array.isArray(value) && value.length > 0
  if (q?.answer_type === 'number') return String(value).trim() !== '' && Number.isFinite(Number(value))
  return String(value).trim() !== ''
}

/** Evaluate a parsed condition against an answer. Unanswered → false. */
export function evalCondition(cond, value, q) {
  if (!cond) return true
  if (!isAnswered(q, value)) return false
  if (cond.in) {
    const v = norm(value)
    return cond.in.some(o => norm(o) === v)
  }
  if (cond.any) {
    const picked = new Set((Array.isArray(value) ? value : [value]).map(norm))
    return cond.any.some(o => picked.has(norm(o)))
  }
  const n = Number(value)
  if (!Number.isFinite(n)) return false
  if (cond.eq != null) return n === cond.eq
  if (cond.gt != null) return n > cond.gt
  if (cond.gte != null) return n >= cond.gte
  if (cond.lt != null) return n < cond.lt
  if (cond.lte != null) return n <= cond.lte
  if (cond.between) return n >= cond.between[0] && n <= cond.between[1]
  return false
}

/** Short human text for a parsed condition (for the "why" tooltip). */
export function describeCondition(cond) {
  if (!cond) return 'any'
  if (cond.in) return cond.in.join(' or ')
  if (cond.any) return `includes ${cond.any.join(' or ')}`
  if (cond.eq != null) return `= ${cond.eq}`
  if (cond.gt != null) return `> ${cond.gt}`
  if (cond.gte != null) return `≥ ${cond.gte}`
  if (cond.lt != null) return `< ${cond.lt}`
  if (cond.lte != null) return `≤ ${cond.lte}`
  if (cond.between) return `${cond.between[0]}–${cond.between[1]}`
  return '?'
}
