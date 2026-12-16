// Product Wizard Excel import: template sheets → questions / rules / tests, plus validation.
// Pure (takes plain row arrays), so it's unit-testable. The page reads the file with SheetJS:
//   XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })  → rows: string[][]
//
// Layout (spec §1): Questions — header row 4, data from row 5.  Rules — header row 4, row 5 = display
// only, data from row 6, question columns start at H and are mapped by their row-4 header (Q1, Q2 …).
// Test Cases — header row 4, data from row 5; one row per expected part, grouped by Test ID.
// Untrusted input: every cell is trimmed and length-capped; row counts are capped.

import { parseQty, qtyRefs, WizardParseError } from './expr.js'
import { parseCondition, optionsOf } from './conditions.js'
import { parseAnswerString, runTests } from './engine.js'

export const LIMITS = { questions: 500, rules: 5000, tests: 2000, options: 15, cell: 2000, fileBytes: 5 * 1024 * 1024 }

const TYPE_MAP = { 'pick one': 'pick_one', 'pick many': 'pick_many', 'number': 'number', 'yes/no': 'yes_no', 'yes / no': 'yes_no', 'yes-no': 'yes_no' }
const RULE_TYPE_MAP = { 'add part': 'add_part', 'show warning': 'warning', 'warning': 'warning' }

const cell = (row, i) => String(row?.[i] ?? '').trim().slice(0, LIMITS.cell)
const isYes = (s) => /^(yes|y|true|1)$/i.test(s)
const qNum = (k) => parseInt(String(k).slice(1), 10)

/** Find a sheet's rows by name, case-insensitively. */
export function findSheet(sheets, name) {
  const key = Object.keys(sheets).find(k => k.trim().toLowerCase() === name.toLowerCase())
  return key ? sheets[key] : null
}

/** Sheets to import (skips "Example…" and the "Lists" helper sheet). */
export const importableSheetName = (name) => !/^example/i.test(name.trim()) && name.trim().toLowerCase() !== 'lists'

/**
 * Parse + validate. sheets: { [sheetName]: string[][] }. catalog: [{ id, part_number, name }] (this org's active products).
 * Returns { questions, rules, tests, errors:[{where, message}], warnings:[{where, message}], testResults, counts }.
 */
export function importWizard(sheets, catalog = []) {
  const errors = [], warnings = []
  const err = (where, message) => errors.push({ where, message })
  const warn = (where, message) => warnings.push({ where, message })

  // ── Questions ──────────────────────────────────────────────────────────────
  const qRows = findSheet(sheets, 'Questions')
  if (!qRows) err('Questions', 'The workbook has no "Questions" sheet')
  const questions = []
  const qByKey = {}
  const rawShowIf = []
  ;(qRows || []).slice(4).forEach((row, i) => {
    const rowNo = i + 5
    const text = cell(row, 2)
    if (!text) return // unused question row
    if (questions.length >= LIMITS.questions) { if (questions.length === LIMITS.questions) err('Questions', `More than ${LIMITS.questions} questions`); return }
    const where = `Questions row ${rowNo}`
    const key = cell(row, 0).toUpperCase()
    if (!/^Q\d{1,4}$/.test(key)) { err(where, `Question ID "${cell(row, 0)}" should look like Q1`); return }
    if (qByKey[key]) { err(where, `Duplicate question ID ${key}`); return }
    const typeText = cell(row, 3).toLowerCase()
    const answer_type = TYPE_MAP[typeText]
    if (!answer_type) { err(where, `${key}: answer type "${cell(row, 3)}" should be Pick One, Pick Many, Number or Yes/No`); return }
    const options = []
    for (let c = 8; c < 8 + LIMITS.options; c++) {
      const o = cell(row, c).slice(0, 200)
      if (o && !options.some(x => x.toLowerCase() === o.toLowerCase())) options.push(o)
    }
    if ((answer_type === 'pick_one' || answer_type === 'pick_many') && options.length === 0) err(where, `${key}: a ${cell(row, 3)} question needs at least one option`)
    if (options.some(o => o.includes(','))) warn(where, `${key}: an option contains a comma — rule cells split on commas, so it can't be matched`)
    const q = {
      question_key: key, sort_order: questions.length + 1, section: cell(row, 1).slice(0, 200), text: text.slice(0, 1000),
      answer_type, required: isYes(cell(row, 4)), options: answer_type === 'yes_no' || answer_type === 'number' ? [] : options,
      show_if: null, help_text: cell(row, 7),
    }
    questions.push(q)
    qByKey[key] = q
    const siQ = cell(row, 5).toUpperCase(), siA = cell(row, 6)
    if (siQ || siA) rawShowIf.push({ q, where, siQ, siA })
  })
  // Show-only-if: must reference an earlier question; condition parsed against it
  for (const { q, where, siQ, siA } of rawShowIf) {
    const ref = qByKey[siQ]
    if (!siQ || !siA) { err(where, `${q.question_key}: "Show Only If" needs both a question and an answer`); continue }
    if (!ref) { err(where, `${q.question_key}: shows only if ${siQ}, which doesn't exist`); continue }
    if (ref.sort_order >= q.sort_order) { err(where, `${q.question_key}: shows only if ${siQ}, which comes later — it must refer to an earlier question`); continue }
    try { q.show_if = { question: siQ, condition: parseCondition(siA, ref) } }
    catch (e) { err(where, `${q.question_key} show-if: ${e.message}`) }
  }

  // ── Rules ──────────────────────────────────────────────────────────────────
  const rRows = findSheet(sheets, 'Rules')
  if (!rRows) err('Rules', 'The workbook has no "Rules" sheet')
  const header = (rRows || [])[3] || []
  const qCols = [] // [{ col, key }]
  for (let c = 7; c < header.length; c++) {
    const h = cell(header, c).toUpperCase()
    if (/^Q\d{1,4}$/.test(h)) qCols.push({ col: c, key: h })
  }
  const skuMap = new Map()
  catalog.forEach(p => { if (p.part_number) skuMap.set(String(p.part_number).trim().toLowerCase(), p) })
  const rules = []
  const usedKeys = new Set()
  const seenRuleKeys = new Set()
  ;(rRows || []).slice(5).forEach((row, i) => {
    const rowNo = i + 6
    const typeText = cell(row, 1), sku = cell(row, 3).slice(0, 200), qtyText = cell(row, 4).slice(0, 500), message = cell(row, 5)
    if (!typeText && !sku && !qtyText && !message) return
    if (rules.length >= LIMITS.rules) { if (rules.length === LIMITS.rules) err('Rules', `More than ${LIMITS.rules} rules`); return }
    let rule_key = cell(row, 0).slice(0, 40) || `R${String(rules.length + 1).padStart(3, '0')}`
    const where = `Rules row ${rowNo} (${rule_key})`
    if (seenRuleKeys.has(rule_key.toUpperCase())) { warn(where, `Duplicate rule ID ${rule_key} — renamed`); rule_key = `${rule_key}-${rowNo}` }
    seenRuleKeys.add(rule_key.toUpperCase())
    const rule_type = RULE_TYPE_MAP[typeText.toLowerCase()]
    if (!rule_type) { err(where, `Rule type "${typeText}" should be Add Part or Show Warning`); return }
    const rule = { rule_key, sort_order: rules.length + 1, rule_type, product_line: cell(row, 2).slice(0, 200), product_id: null, sku: null, qty_expr: null, message: message || null, conditions: {} }

    for (const { col, key } of qCols) {
      const v = cell(row, col)
      if (!v) continue
      const q = qByKey[key]
      if (!q) continue // column for an unused question — ignored (spec)
      try { rule.conditions[key] = parseCondition(v, q); usedKeys.add(key) }
      catch (e) { err(where, `${key}: ${e instanceof WizardParseError ? e.message : 'bad condition'}`) }
    }

    if (rule_type === 'add_part') {
      if (!sku) err(where, 'Add Part rule has no SKU')
      if (!qtyText) err(where, 'Add Part rule has no Qty')
      if (sku) {
        const prod = skuMap.get(sku.toLowerCase())
        if (!prod) err(where, `SKU "${sku}" isn't in your catalog`)
        else { rule.product_id = prod.id; rule.sku = prod.part_number }
        if (!prod) rule.sku = sku
      }
      if (qtyText) {
        try {
          const refs = qtyRefs(parseQty(qtyText))
          for (const k of refs) {
            usedKeys.add(k)
            if (!qByKey[k]) err(where, `Qty uses ${k}, which doesn't exist`)
            else if (qByKey[k].answer_type !== 'number') err(where, `Qty uses ${k}, which isn't a Number question`)
          }
          rule.qty_expr = qtyText.replace(/^=\s*/, '')
        } catch (e) { err(where, `Qty "${qtyText}": ${e.message}`) }
      }
      if (!rule.product_line) warn(where, 'Product Line is blank')
    } else if (!message) {
      err(where, 'Show Warning rule has no message')
    }
    rules.push(rule)
  })

  // An empty template must not save as an empty wizard
  if (qRows && questions.length === 0) err('Questions', 'No questions found. Fill in the Question column (C) from row 5 on the Questions tab.')
  if (rRows && !rules.some(r => r.rule_type === 'add_part')) err('Rules', 'No Add Part rules found. Add rules from row 6 on the Rules tab.')

  // Questions nothing refers to (no rule condition / qty, no show-if)
  questions.forEach(q => { if (q.show_if) usedKeys.add(q.show_if.question) })
  questions.filter(q => !usedKeys.has(q.question_key)).forEach(q => warn(`Questions ${q.question_key}`, `${q.question_key} isn't used by any rule`))

  // ── Test Cases ─────────────────────────────────────────────────────────────
  const tRows = findSheet(sheets, 'Test Cases')
  const testsByKey = new Map()
  ;(tRows || []).slice(4).forEach((row, i) => {
    const rowNo = i + 5
    const key = cell(row, 0).slice(0, 40)
    if (!key) return
    if (!testsByKey.has(key) && testsByKey.size >= LIMITS.tests) return
    if (!testsByKey.has(key)) testsByKey.set(key, { test_key: key, scenario: '', answersText: '', expected: [], rowNo })
    const t = testsByKey.get(key)
    if (!t.scenario && cell(row, 1)) t.scenario = cell(row, 1).slice(0, 1000)
    if (!t.answersText && cell(row, 2)) t.answersText = cell(row, 2)
    const sku = cell(row, 3), qty = cell(row, 4)
    if (sku) {
      const n = Number(qty)
      if (!Number.isFinite(n)) warn(`Test Cases row ${rowNo} (${key})`, `Expected Qty "${qty}" isn't a number`)
      else t.expected.push({ sku, qty: n })
    }
  })
  const tests = []
  for (const t of testsByKey.values()) {
    const { answers, errors: aErr } = parseAnswerString(t.answersText, questions)
    aErr.forEach(m => warn(`Test ${t.test_key}`, m))
    tests.push({ test_key: t.test_key, scenario: t.scenario, answers, expected: t.expected })
  }
  const testResults = errors.length ? [] : runTests({ questions, rules, tests })
  testResults.filter(r => !r.pass).forEach(r => warn(`Test ${r.test_key}`,
    'Failed: ' + r.diffs.map(d => `${d.sku.toUpperCase()} expected ${d.expected}, got ${d.actual}`).join('; ')))

  const productLines = new Set(rules.filter(r => r.rule_type === 'add_part' && r.product_line).map(r => r.product_line.toLowerCase()))
  return {
    questions, rules, tests, errors, warnings, testResults,
    counts: {
      questions: questions.length, rules: rules.length, productLines: productLines.size,
      tests: tests.length, testsPassed: testResults.filter(r => r.pass).length,
    },
  }
}

export { optionsOf, qNum }
