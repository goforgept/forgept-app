import { describe, it, expect } from 'vitest'
import { parseQty, evalQty, qtyRefs, WizardParseError } from './expr.js'
import { parseCondition, evalCondition } from './conditions.js'
import { visibleQuestions, pruneAnswers, evaluateWizard, parseAnswerString, runTests, missingRequired } from './engine.js'

// ── Reference wizard from the template's Example tabs (spec §10) ──────────────
const Q = (key, sort, text, answer_type, options = [], show_if = null) =>
  ({ question_key: key, sort_order: sort, text, answer_type, options, show_if, required: false })
const questions = [
  Q('Q1', 1, 'Building type', 'pick_one', ['Single-family', 'Commercial', 'Multi-tenant']),
  Q('Q2', 2, 'Entrances', 'number'),
  Q('Q3', 3, 'Mounting', 'pick_one', ['Surface', 'Flush', 'Vandal-resistant']),
  Q('Q4', 4, 'Tenant units', 'number', [], { question: 'Q1', condition: { in: ['Multi-tenant'] } }),
  Q('Q5', 5, 'Master stations', 'number', [], { question: 'Q1', condition: { in: ['Commercial'] } }),
  Q('Q6', 6, 'Integrations', 'pick_many', ['Access control', 'Phone / SIP', 'Mobile app', 'None']),
]
const qk = Object.fromEntries(questions.map(q => [q.question_key, q]))
let n = 0
const R = (sku, qty, cells, type = 'add_part', message = '') => {
  n++
  const conditions = {}
  for (const [k, v] of Object.entries(cells)) conditions[k] = parseCondition(v, qk[k])
  return { rule_key: `R${String(n).padStart(3, '0')}`, sort_order: n, rule_type: type, sku, qty_expr: qty, message, product_line: sku ? sku.split('-')[1] : '', conditions }
}
const rules = [
  R('EX-R-KIT', '1', { Q1: 'Single-family' }),
  R('EX-R-DOOR', 'Q2-1', { Q1: 'Single-family', Q2: '>1' }),
  R(null, '', { Q1: 'Single-family', Q2: '>4' }, 'warning', 'More than 4 entrances — consider a commercial system'),
  R('EX-C-DOOR-S', 'Q2', { Q1: 'Commercial', Q3: 'Surface' }),
  R('EX-C-DOOR-F', 'Q2', { Q1: 'Commercial', Q3: 'Flush, Vandal-resistant' }),
  R('EX-C-MASTER', 'Q5', { Q1: 'Commercial' }),
  R('EX-C-PSU', 'ROUNDUP((Q2+Q5)/8)', { Q1: 'Commercial' }),
  R('EX-M-ENTRY', 'Q2', { Q1: 'Multi-tenant' }),
  R('EX-M-TENANT', 'Q4', { Q1: 'Multi-tenant' }),
  R('EX-M-GW', 'ROUNDUP(Q4/24)', { Q1: 'Multi-tenant' }),
  R('EX-BB-V', 'Q2', { Q3: 'Vandal-resistant' }),
  R('EX-AC-ADPT', 'Q2', { Q6: 'Access control' }),
  R('EX-SIP-LIC', '1', { Q6: 'Phone / SIP' }),
]
const run = (answers) => evaluateWizard({ questions, rules, answers: pruneAnswers(questions, answers) })
const asMap = (lines) => Object.fromEntries(lines.map(l => [l.sku, l.qty]))

describe('reference test (spec §10)', () => {
  it('multi-tenant', () => {
    const r = run({ Q1: 'Multi-tenant', Q2: 2, Q3: 'Surface', Q4: 40, Q6: ['Access control'] })
    expect(asMap(r.lines)).toEqual({ 'EX-M-ENTRY': 2, 'EX-M-TENANT': 40, 'EX-M-GW': 2, 'EX-AC-ADPT': 2 })
    expect(r.warnings).toEqual([])
  })
  it('commercial', () => {
    const r = run({ Q1: 'Commercial', Q2: 3, Q3: 'Vandal-resistant', Q5: 6, Q6: ['None'] })
    expect(asMap(r.lines)).toEqual({ 'EX-C-DOOR-F': 3, 'EX-C-MASTER': 6, 'EX-C-PSU': 2, 'EX-BB-V': 3 })
    expect(r.warnings).toEqual([])
  })
  it('single-family with warning', () => {
    const r = run({ Q1: 'Single-family', Q2: 5, Q3: 'Surface' })
    expect(asMap(r.lines)).toEqual({ 'EX-R-KIT': 1, 'EX-R-DOOR': 4 })
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0].rule_key).toBe('R003')
  })
  it('lines come out in rule order', () => {
    const r = run({ Q1: 'Commercial', Q2: 3, Q3: 'Vandal-resistant', Q5: 6, Q6: ['None'] })
    expect(r.lines.map(l => l.sku)).toEqual(['EX-C-DOOR-F', 'EX-C-MASTER', 'EX-C-PSU', 'EX-BB-V'])
  })
})

describe('quantity expressions', () => {
  const ev = (s, vals = {}) => evalQty(parseQty(s), k => vals[k] ?? 0)
  it('arithmetic and precedence', () => {
    expect(ev('2+3*4')).toBe(14)
    expect(ev('(2+3)*4')).toBe(20)
    expect(ev('=Q2-1', { Q2: 5 })).toBe(4)
    expect(ev('q2 * 2', { Q2: 3 })).toBe(6)
  })
  it('ROUNDUP is ceil, case-insensitive', () => {
    expect(ev('ROUNDUP(40/24)')).toBe(2)
    expect(ev('roundup(48/24)')).toBe(2)
    expect(ev('ROUNDUP(0.1*30)')).toBe(3) // float noise must not push 3 to 4
  })
  it('divide by zero → 0, unanswered refs → 0', () => {
    expect(ev('Q4/Q9')).toBe(0)
    expect(ev('Q9 + 1')).toBe(1)
  })
  it('refs', () => {
    expect([...qtyRefs(parseQty('ROUNDUP((Q2+Q5)/8)'))].sort()).toEqual(['Q2', 'Q5'])
  })
  it('rejects anything else (no eval)', () => {
    for (const bad of ['', '2+', '(2', 'alert(1)', 'Q2; drop', '2**3', 'ROUNDUP 2', 'Math.max(1)', '-1', 'Q2x', 'constructor']) {
      expect(() => parseQty(bad), bad).toThrow(WizardParseError)
    }
  })
  it('rejects deep nesting', () => {
    expect(() => parseQty('('.repeat(60) + '1' + ')'.repeat(60))).toThrow(WizardParseError)
  })
})

describe('conditions', () => {
  it('pick one: comma OR, case-insensitive, canonical', () => {
    expect(parseCondition(' commercial ,MULTI-TENANT', qk.Q1)).toEqual({ in: ['Commercial', 'Multi-tenant'] })
    expect(evalCondition({ in: ['Commercial'] }, 'commercial', qk.Q1)).toBe(true)
  })
  it('pick many: any selected', () => {
    const c = parseCondition('Access control, Mobile app', qk.Q6)
    expect(c).toEqual({ any: ['Access control', 'Mobile app'] })
    expect(evalCondition(c, ['Mobile app'], qk.Q6)).toBe(true)
    expect(evalCondition(c, ['None'], qk.Q6)).toBe(false)
    expect(evalCondition(c, [], qk.Q6)).toBe(false)
  })
  it('numbers: comparisons and inclusive ranges', () => {
    expect(parseCondition('5', qk.Q2)).toEqual({ eq: 5 })
    expect(parseCondition('>=10', qk.Q2)).toEqual({ gte: 10 })
    expect(parseCondition('<8', qk.Q2)).toEqual({ lt: 8 })
    expect(parseCondition('<= 3', qk.Q2)).toEqual({ lte: 3 })
    expect(parseCondition('24-1', qk.Q2)).toEqual({ between: [1, 24] })
    const range = parseCondition('1-24', qk.Q2)
    expect(evalCondition(range, 1, qk.Q2)).toBe(true)
    expect(evalCondition(range, 24, qk.Q2)).toBe(true)
    expect(evalCondition(range, 25, qk.Q2)).toBe(false)
  })
  it('yes/no has implicit options', () => {
    const yn = { question_key: 'Q9', answer_type: 'yes_no' }
    expect(parseCondition('yes', yn)).toEqual({ in: ['Yes'] })
  })
  it('errors on unknown options and bad numbers', () => {
    expect(() => parseCondition('Warehouse', qk.Q1)).toThrow(/isn't an option/)
    expect(() => parseCondition('lots', qk.Q2)).toThrow(/number condition/)
  })
  it('unanswered → false (even for < conditions)', () => {
    expect(evalCondition({ lt: 5 }, undefined, qk.Q2)).toBe(false)
    expect(evalCondition({ lt: 5 }, '', qk.Q2)).toBe(false)
  })
  it('blank cell = any answer', () => {
    expect(parseCondition('  ', qk.Q1)).toBeNull()
  })
})

describe('hidden questions', () => {
  it('show-if hides and pruning clears the answer', () => {
    const a = { Q1: 'Commercial', Q4: 40 }
    expect(visibleQuestions(questions, a).map(q => q.question_key)).not.toContain('Q4')
    expect(pruneAnswers(questions, a)).toEqual({ Q1: 'Commercial' })
  })
  it('a condition on a hidden question is false even if a stale answer is passed', () => {
    // Q4 hidden (Q1 = Commercial) → EX-M-* rules must not fire, and Q4 counts as 0 in math
    const r = evaluateWizard({ questions, rules, answers: { Q1: 'Commercial', Q2: 1, Q3: 'Surface', Q4: 40, Q5: 0 } })
    expect(asMap(r.lines)['EX-M-GW']).toBeUndefined()
    expect(asMap(r.lines)['EX-C-PSU']).toBe(1)
  })
  it('chained show-if: child of a hidden question is hidden', () => {
    const qs = [...questions, Q('Q7', 7, 'Units per gateway', 'number', [], { question: 'Q4', condition: { gt: 0 } })]
    expect(visibleQuestions(qs, { Q1: 'Commercial', Q4: 10 }).map(q => q.question_key)).not.toContain('Q7')
    expect(visibleQuestions(qs, { Q1: 'Multi-tenant', Q4: 10 }).map(q => q.question_key)).toContain('Q7')
  })
  it('required only counts visible questions', () => {
    const qs = questions.map(q => ({ ...q, required: q.question_key === 'Q4' }))
    expect(missingRequired(qs, { Q1: 'Commercial' })).toHaveLength(0)
    expect(missingRequired(qs, { Q1: 'Multi-tenant' }).map(q => q.question_key)).toEqual(['Q4'])
  })
})

describe('summing and dropping', () => {
  it('same SKU from multiple rules sums into one line with all rule keys', () => {
    const rs = [
      { rule_key: 'A', sort_order: 1, rule_type: 'add_part', sku: 'PSU-1', qty_expr: '1', conditions: {} },
      { rule_key: 'B', sort_order: 2, rule_type: 'add_part', sku: 'OTHER', qty_expr: '1', conditions: {} },
      { rule_key: 'C', sort_order: 3, rule_type: 'add_part', sku: 'psu-1 ', qty_expr: 'Q2', conditions: {} },
    ]
    const r = evaluateWizard({ questions, rules: rs, answers: { Q2: 3 } })
    expect(r.lines).toEqual([
      { product_id: null, sku: 'PSU-1', qty: 4, product_line: '', rule_keys: ['A', 'C'] },
      { product_id: null, sku: 'OTHER', qty: 1, product_line: '', rule_keys: ['B'] },
    ])
  })
  it('qty ≤ 0 drops the line; fractional qty rounds up', () => {
    const rs = [
      { rule_key: 'A', sort_order: 1, rule_type: 'add_part', sku: 'X', qty_expr: 'Q2-1', conditions: {} },
      { rule_key: 'B', sort_order: 2, rule_type: 'add_part', sku: 'Y', qty_expr: 'Q2/4', conditions: {} },
    ]
    const r = evaluateWizard({ questions, rules: rs, answers: { Q2: 1 } })
    expect(asMap(r.lines)).toEqual({ Y: 1 })
  })
  it('a bad stored expression is skipped, not thrown', () => {
    const rs = [{ rule_key: 'A', sort_order: 1, rule_type: 'add_part', sku: 'X', qty_expr: '2+', conditions: {} }]
    expect(evaluateWizard({ questions, rules: rs, answers: {} }).lines).toEqual([])
  })
})

describe('test cases', () => {
  it('parses an answers cell', () => {
    const { answers, errors } = parseAnswerString('q1=multi-tenant; Q2=2; Q6=Access control, mobile app', questions)
    expect(errors).toEqual([])
    expect(answers).toEqual({ Q1: 'Multi-tenant', Q2: 2, Q6: ['Access control', 'Mobile app'] })
  })
  it('reports bad answers', () => {
    expect(parseAnswerString('Q1=Warehouse; Q99=1; Q2=many', questions).errors).toHaveLength(3)
  })
  it('runTests passes and fails with diffs', () => {
    const res = runTests({ questions, rules, tests: [
      { test_key: 'T1', answers: { Q1: 'Single-family', Q2: 5, Q3: 'Surface' }, expected: [{ sku: 'EX-R-KIT', qty: 1 }, { sku: 'EX-R-DOOR', qty: 4 }] },
      { test_key: 'T2', answers: { Q1: 'Single-family', Q2: 5, Q3: 'Surface' }, expected: [{ sku: 'EX-R-KIT', qty: 2 }] },
    ] })
    expect(res[0].pass).toBe(true)
    expect(res[1].pass).toBe(false)
    expect(res[1].diffs).toEqual([{ sku: 'ex-r-kit', expected: 2, actual: 1 }, { sku: 'ex-r-door', expected: 0, actual: 4 }])
  })
})
