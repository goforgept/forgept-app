import { describe, it, expect, vi } from 'vitest'
vi.mock('../../supabase', () => ({ supabase: {} }))
import * as XLSX from 'xlsx'
import { definitionToSheets, conditionToCell, answersToCell, buildWorkbook } from './exportWorkbook.js'
import { importWizard } from './importWorkbook.js'
import { workbookToSheets } from './api.js'

const questions = [
  { question_key: 'Q1', sort_order: 1, section: 'Site', text: 'Building type', answer_type: 'pick_one', required: true, options: ['Commercial', 'Multi-tenant'], show_if: null, help_text: 'Pick one' },
  { question_key: 'Q2', sort_order: 2, section: 'Site', text: 'Entrances', answer_type: 'number', required: true, options: [], show_if: null, help_text: '' },
  { question_key: 'Q3', sort_order: 3, section: 'Site', text: 'Tenants', answer_type: 'number', required: false, options: [], show_if: { question: 'Q1', condition: { in: ['Multi-tenant'] } }, help_text: '' },
  { question_key: 'Q4', sort_order: 4, section: 'Extras', text: 'Integrations', answer_type: 'pick_many', required: false, options: ['Access control', 'Mobile app'], show_if: null, help_text: '' },
  { question_key: 'Q5', sort_order: 5, section: 'Extras', text: 'Vandal?', answer_type: 'yes_no', required: false, options: [], show_if: { question: 'Q2', condition: { between: [1, 4] } }, help_text: '' },
]
const rules = [
  { rule_key: 'R001', sort_order: 1, rule_type: 'add_part', product_line: 'Doors', product_id: 'p1', sku: 'DOOR-1', qty_expr: 'Q2', message: null, conditions: { Q1: { in: ['Commercial'] }, Q5: { in: ['No'] } } },
  { rule_key: 'R002', sort_order: 2, rule_type: 'add_part', product_line: 'Tenants', product_id: 'p2', sku: 'GW-24', qty_expr: 'ROUNDUP(Q3/24)', message: null, conditions: { Q1: { in: ['Multi-tenant'] }, Q3: { gte: 1 } } },
  { rule_key: 'R003', sort_order: 3, rule_type: 'warning', product_line: null, product_id: null, sku: null, qty_expr: null, message: 'Big job', conditions: { Q2: { gt: 6 } } },
  { rule_key: 'R004', sort_order: 4, rule_type: 'add_part', product_line: 'Extras', product_id: 'p3', sku: 'AC-1', qty_expr: '1', message: null, conditions: { Q4: { any: ['Access control'] } } },
]
const tests = [{ test_key: 'T1', scenario: 'Office', answers: { Q4: ['Access control'], Q1: 'Commercial', Q2: 3, Q5: 'No' }, expected: [{ sku: 'DOOR-1', qty: 3 }, { sku: 'AC-1', qty: 1 }] }]
const catalog = [{ id: 'p1', part_number: 'DOOR-1' }, { id: 'p2', part_number: 'GW-24' }, { id: 'p3', part_number: 'AC-1' }]

describe('export', () => {
  it('cells', () => {
    expect(conditionToCell({ lte: 3 })).toBe('<=3')
    expect(conditionToCell({ between: [1, 24] })).toBe('1-24')
    expect(answersToCell(tests[0].answers, questions)).toBe('Q1=Commercial; Q2=3; Q4=Access control; Q5=No')
  })
  it('round-trips through a real .xlsx and the importer', () => {
    const bytes = buildWorkbook(XLSX, definitionToSheets({ questions, rules, tests }, { name: 'Intercom', version: 2 }))
    const back = importWizard(workbookToSheets(XLSX, XLSX.read(bytes)), catalog)
    expect(back.errors).toEqual([])
    expect(back.counts.testsPassed).toBe(1)
    const strip = (q) => ({ ...q, help_text: q.help_text || '', section: q.section || '' })
    expect(back.questions.map(strip)).toEqual(questions.map(strip))
    expect(back.rules.map(r => ({ ...r, product_line: r.product_line || null, message: r.message || null }))).toEqual(rules)
  })
})
