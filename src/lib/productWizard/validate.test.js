import { describe, it, expect } from 'vitest'
import { validateDefinition, conditionProblem, qtyMode, qtyExpr, describeQty } from './validate.js'

const q1 = { question_key: 'Q1', text: 'Building type', answer_type: 'pick_one', options: ['Commercial', 'Residential'], show_if: null }
const q2 = { question_key: 'Q2', text: 'Entrances', answer_type: 'number', options: [], show_if: null }
const catalog = new Map([['p1', { id: 'p1', part_number: 'A-1' }]])
const goodRule = { rule_key: 'R001', rule_type: 'add_part', product_id: 'p1', sku: 'A-1', qty_expr: 'Q2', conditions: { Q1: { in: ['Commercial'] } } }

describe('validateDefinition', () => {
  it('passes a good definition and runs tests', () => {
    const tests = [{ test_key: 'T1', answers: { Q1: 'Commercial', Q2: 3 }, expected: [{ sku: 'A-1', qty: 3 }] }]
    const r = validateDefinition({ questions: [q1, q2], rules: [goodRule], tests }, catalog)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    expect(r.testResults[0].pass).toBe(true)
  })
  it('empty wizard is an error', () => {
    expect(validateDefinition({}, catalog).errors.map(e => e.where)).toEqual(['Questions', 'Rules'])
  })
  it('stale option, deleted question, missing part, non-number qty', () => {
    const rules = [
      { ...goodRule, conditions: { Q1: { in: ['Warehouse'] }, Q9: { eq: 1 } } },
      { rule_key: 'R002', rule_type: 'add_part', product_id: null, qty_expr: 'Q1' },
      { rule_key: 'R003', rule_type: 'warning', message: '' },
    ]
    const msgs = validateDefinition({ questions: [q1, q2], rules }, catalog).errors.map(e => e.message)
    expect(msgs).toContain('Q1: "Warehouse" is no longer an answer to Q1')
    expect(msgs).toContain('Q9: refers to a question that no longer exists')
    expect(msgs).toContain('Pick a part from your catalog')
    expect(msgs).toContain("Quantity uses Q1, which isn't a number question")
    expect(msgs).toContain('Warning message is blank')
  })
  it('show-if must point to an earlier question', () => {
    const qa = { ...q1, show_if: { question: 'Q2', condition: { gt: 1 } } }
    const msgs = validateDefinition({ questions: [qa, q2], rules: [goodRule] }, catalog).errors.map(e => e.message)
    expect(msgs.some(m => m.includes('earlier question'))).toBe(true)
  })
  it('unused question is a warning; failed test is a warning', () => {
    const q3 = { question_key: 'Q3', text: 'Color', answer_type: 'yes_no', options: [] }
    const tests = [{ test_key: 'T1', answers: { Q1: 'Commercial', Q2: 3 }, expected: [{ sku: 'A-1', qty: 9 }] }]
    const r = validateDefinition({ questions: [q1, q2, q3], rules: [goodRule], tests }, catalog)
    expect(r.errors).toEqual([])
    expect(r.warnings.map(w => w.message)).toEqual(["Q3 isn't used by any rule yet", 'Failed: A-1 expected 9, got 3'])
  })
})

describe('conditionProblem', () => {
  it('numbers and picks', () => {
    expect(conditionProblem({ between: [1, 5] }, q2)).toBe(null)
    expect(conditionProblem({ gt: NaN }, q2)).toBe('needs a number')
    expect(conditionProblem({ in: [] }, q1)).toBe('pick at least one answer')
    expect(conditionProblem({ in: ['commercial'] }, q1)).toBe(null)
  })
})

describe('qty helpers', () => {
  it('round-trips modes', () => {
    for (const e of ['2', 'Q2', 'Q2*3', 'ROUNDUP(Q2/8)', '(Q2+Q5)/2']) expect(qtyExpr(qtyMode(e))).toBe(e)
    expect(qtyMode('3*Q4')).toEqual({ mode: 'answer', q: 'Q4', mult: '3' })
    expect(qtyMode('roundup(q2 / 24)')).toEqual({ mode: 'per', q: 'Q2', n: '24' })
  })
  it('describes', () => {
    expect(describeQty('ROUNDUP(Q2/8)', [q2])).toBe('1 per 8 of "Entrances" (rounded up)')
    expect(describeQty('Q2*2', [q2])).toBe('2 × answer to "Entrances"')
  })
})
