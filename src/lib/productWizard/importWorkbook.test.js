import { describe, it, expect } from 'vitest'
import { importWizard, importableSheetName } from './importWorkbook.js'

// Build template-shaped sheets: 3 banner/blank rows, header on row 4, data from row 5 (Rules: row 5 display-only).
const banner = [['ForgePt Product Wizard'], ['Fill in the rows below'], []]
const qHeader = ['Question ID', 'Section', 'Question', 'Answer Type', 'Required?', 'Show Only If Question', 'Show Only If Answer Is', 'Help Text', ...Array.from({ length: 15 }, (_, i) => `Option ${i + 1}`)]
const qRow = (id, section, text, type, req, siQ, siA, help, ...opts) => [id, section, text, type, req, siQ, siA, help, ...opts]
const questionsSheet = [
  ...banner, qHeader,
  qRow('Q1', 'Site', 'Building type', 'Pick One', 'Yes', '', '', 'What kind of building?', 'Single-family', 'Commercial', 'Multi-tenant'),
  qRow('Q2', 'Site', 'Entrances', 'Number', 'Yes', '', '', ''),
  qRow('Q3', 'Hardware', 'Mounting', 'Pick One', 'No', '', '', '', 'Surface', 'Flush', 'Vandal-resistant'),
  qRow('Q4', 'Site', 'Tenant units', 'Number', 'No', 'Q1', 'Multi-tenant', ''),
  qRow('Q5', 'Site', 'Master stations', 'Number', 'No', 'Q1', 'Commercial', ''),
  qRow('Q6', 'Integrations', 'Integrations', 'Pick Many', 'No', '', '', '', 'Access control', 'Phone / SIP', 'Mobile app', 'None'),
  qRow('Q7', '', '', '', '', '', '', ''), // unused row
]
const rHeader = ['Rule ID', 'Rule Type', 'Product Line', 'Catalog SKU', 'Qty', 'Warning / Rep Note', 'Description', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7']
const rDisplay = ['', '', '', '', '', '', '', 'Building type', 'Entrances', 'Mounting', 'Tenant units', 'Master stations', 'Integrations', '']
const rr = (id, type, line, sku, qty, msg, cells) => [id, type, line, sku, qty, msg, 'desc', ...['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'].map(k => cells[k] || '')]
const rulesSheet = [
  ...banner, rHeader, rDisplay,
  rr('R001', 'Add Part', 'Residential', 'EX-R-KIT', '1', '', { Q1: 'Single-family' }),
  rr('R002', 'Add Part', 'Residential', 'EX-R-DOOR', '=Q2-1', '', { Q1: 'Single-family', Q2: '>1' }),
  rr('R003', 'Show Warning', '', '', '', 'More than 4 entrances', { Q1: 'Single-family', Q2: '>4' }),
  rr('R004', 'Add Part', 'Commercial', 'EX-C-DOOR-S', 'Q2', '', { Q1: 'Commercial', Q3: 'Surface' }),
  rr('R005', 'Add Part', 'Commercial', 'EX-C-DOOR-F', 'Q2', '', { Q1: 'Commercial', Q3: 'Flush, Vandal-resistant' }),
  rr('R006', 'Add Part', 'Commercial', 'EX-C-MASTER', 'Q5', '', { Q1: 'Commercial' }),
  rr('R007', 'Add Part', 'Commercial', 'EX-C-PSU', 'ROUNDUP((Q2+Q5)/8)', '', { Q1: 'Commercial' }),
  rr('R008', 'Add Part', 'Multi-tenant', 'EX-M-ENTRY', 'Q2', '', { Q1: 'Multi-tenant' }),
  rr('R009', 'Add Part', 'Multi-tenant', 'EX-M-TENANT', 'Q4', '', { Q1: 'Multi-tenant' }),
  rr('R010', 'Add Part', 'Multi-tenant', 'EX-M-GW', 'ROUNDUP(Q4/24)', '', { Q1: 'Multi-tenant' }),
  rr('R011', 'Add Part', 'Accessories', 'EX-BB-V', 'Q2', '', { Q3: 'Vandal-resistant' }),
  rr('R012', 'Add Part', 'Accessories', 'EX-AC-ADPT', 'Q2', '', { Q6: 'Access control' }),
  rr('R013', 'Add Part', 'Licenses', 'EX-SIP-LIC', '1', '', { Q6: 'Phone / SIP', Q7: 'ignored — unused question' }),
  ['', '', '', '', '', '', 'only a description'], // skipped (B, D, E, F empty)
]
const testsSheet = [
  ...banner, ['Test ID', 'Scenario', 'Answers', 'Expected SKU', 'Expected Qty'],
  ['T1', 'Multi-tenant', 'Q1=Multi-tenant; Q2=2; Q3=Surface; Q4=40; Q6=Access control', 'EX-M-ENTRY', '2'],
  ['T1', '', '', 'EX-M-TENANT', '40'],
  ['T1', '', '', 'EX-M-GW', '2'],
  ['T1', '', '', 'EX-AC-ADPT', '2'],
  ['T2', 'Commercial', 'Q1=Commercial; Q2=3; Q3=Vandal-resistant; Q5=6; Q6=None', 'EX-C-DOOR-F', '3'],
  ['T2', '', '', 'EX-C-MASTER', '6'],
  ['T2', '', '', 'EX-C-PSU', '2'],
  ['T2', '', '', 'EX-BB-V', '3'],
  ['T3', 'Single-family', 'Q1=Single-family; Q2=5; Q3=Surface', 'EX-R-KIT', '1'],
  ['T3', '', '', 'EX-R-DOOR', '4'],
]
const skus = ['EX-R-KIT', 'EX-R-DOOR', 'EX-C-DOOR-S', 'EX-C-DOOR-F', 'EX-C-MASTER', 'EX-C-PSU', 'EX-M-ENTRY', 'EX-M-TENANT', 'EX-M-GW', 'EX-BB-V', 'EX-AC-ADPT', 'EX-SIP-LIC']
const catalog = skus.map((s, i) => ({ id: `p${i}`, part_number: s.toLowerCase(), name: s }))
const sheets = { Questions: questionsSheet, Rules: rulesSheet, 'Test Cases': testsSheet }
const clone = (x) => JSON.parse(JSON.stringify(x))

describe('importWizard — reference template', () => {
  const res = importWizard(sheets, catalog)
  it('imports cleanly with all tests passing', () => {
    expect(res.errors).toEqual([])
    expect(res.counts).toEqual({ questions: 6, rules: 13, productLines: 5, tests: 3, testsPassed: 3 })
  })
  it('maps question fields and show-if', () => {
    const q4 = res.questions.find(q => q.question_key === 'Q4')
    expect(q4.show_if).toEqual({ question: 'Q1', condition: { in: ['Multi-tenant'] } })
    expect(res.questions[0]).toMatchObject({ answer_type: 'pick_one', required: true, options: ['Single-family', 'Commercial', 'Multi-tenant'], help_text: 'What kind of building?' })
  })
  it('resolves SKUs to catalog products and strips leading =', () => {
    const r2 = res.rules.find(r => r.rule_key === 'R002')
    expect(r2).toMatchObject({ product_id: 'p1', sku: 'ex-r-door', qty_expr: 'Q2-1' })
  })
  it('ignores the unused-question column and skips description-only rows', () => {
    expect(res.rules.find(r => r.rule_key === 'R013').conditions).toEqual({ Q6: { any: ['Phone / SIP'] } })
    expect(res.rules).toHaveLength(13)
  })
  it('has no warnings (Show Warning rows need no product line)', () => {
    expect(res.warnings).toEqual([])
  })
})

describe('importWizard — errors block, warnings allow', () => {
  it('unknown SKU', () => {
    const r = importWizard(sheets, catalog.filter(p => p.part_number !== 'ex-m-gw'))
    expect(r.errors.map(e => e.message)).toContain('SKU "EX-M-GW" isn\'t in your catalog')
  })
  it('condition value not an option, and bad number condition', () => {
    const s = clone(sheets)
    s.Rules[5][7] = 'Warehouse'
    s.Rules[6][8] = 'lots'
    const msgs = importWizard(s, catalog).errors.map(e => e.message)
    expect(msgs.some(m => m.includes('"Warehouse" isn\'t an option of Q1'))).toBe(true)
    expect(msgs.some(m => m.includes('number condition'))).toBe(true)
  })
  it('qty referencing a non-number or missing question, or unparseable', () => {
    const s = clone(sheets)
    s.Rules[5][4] = 'Q1*2'
    s.Rules[6][4] = 'Q99'
    s.Rules[8][4] = 'Q2+'
    const msgs = importWizard(s, catalog).errors.map(e => e.message)
    expect(msgs).toContain("Qty uses Q1, which isn't a Number question")
    expect(msgs).toContain("Qty uses Q99, which doesn't exist")
    expect(msgs.some(m => m.startsWith('Qty "Q2+"'))).toBe(true)
  })
  it('show-if referencing a later or missing question; duplicate question ID', () => {
    const s = clone(sheets)
    s.Questions[4][5] = 'Q3'; s.Questions[4][6] = 'Surface' // Q1 shows if Q3 (later)
    s.Questions[5][5] = 'Q42'; s.Questions[5][6] = '1'
    s.Questions[10][0] = 'Q1' // Q7 row reused as duplicate… but it's empty text, so give it text
    s.Questions[10][2] = 'Dup'; s.Questions[10][3] = 'Number'
    const msgs = importWizard(s, catalog).errors.map(e => e.message)
    expect(msgs.some(m => m.includes('which comes later'))).toBe(true)
    expect(msgs.some(m => m.includes("Q42, which doesn't exist"))).toBe(true)
    expect(msgs).toContain('Duplicate question ID Q1')
  })
  it('Add Part without SKU/Qty, warning without message', () => {
    const s = clone(sheets)
    s.Rules[5][3] = ''; s.Rules[5][4] = ''
    s.Rules[7][5] = ''
    const msgs = importWizard(s, catalog).errors.map(e => e.message)
    expect(msgs).toContain('Add Part rule has no SKU')
    expect(msgs).toContain('Add Part rule has no Qty')
    expect(msgs).toContain('Show Warning rule has no message')
  })
  it('warnings: unused question, blank product line, failed test', () => {
    const s = clone(sheets)
    s.Questions.splice(10, 0, qRow('Q8', '', 'Color', 'Pick One', 'No', '', '', '', 'White', 'Black'))
    s.Rules[6][2] = ''
    s['Test Cases'][13][4] = '9'
    const r = importWizard(s, catalog)
    expect(r.errors).toEqual([])
    const msgs = r.warnings.map(w => w.message)
    expect(msgs).toContain("Q8 isn't used by any rule")
    expect(msgs).toContain('Product Line is blank')
    expect(msgs.some(m => m.startsWith('Failed: EX-R-DOOR expected 9, got 4'))).toBe(true)
    expect(r.counts.testsPassed).toBe(2)
  })
  it('blank template (no questions / no rules) is an error, not an empty wizard', () => {
    const r = importWizard({ Questions: [...banner, qHeader, qRow('Q1', '', '', '', '', '', '', '')], Rules: [...banner, rHeader, rDisplay], 'Test Cases': [] }, catalog)
    expect(r.errors.map(e => e.where)).toEqual(['Questions', 'Rules'])
  })
  it('missing sheets', () => {
    expect(importWizard({}, catalog).errors.map(e => e.where)).toEqual(['Questions', 'Rules'])
  })
  it('header-mapped question columns (order and extras beyond Q40)', () => {
    const s = clone(sheets)
    // swap the Q1 and Q2 columns in header and every row — mapping must follow the header, not position
    for (const row of s.Rules) { if (row.length > 8) { const t = row[7]; row[7] = row[8]; row[8] = t } }
    expect(importWizard(s, catalog).errors).toEqual([])
  })
})

describe('sheet filter', () => {
  it('skips Example sheets and Lists', () => {
    expect(['Questions', 'Rules', 'Example Questions', 'example rules', 'Lists', 'Test Cases'].filter(importableSheetName))
      .toEqual(['Questions', 'Rules', 'Test Cases'])
  })
})
