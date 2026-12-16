// Product Wizard Excel export: a saved definition → the same sheet layout the importer reads,
// so an exported file can be edited and uploaded again as a new version. Pure (plain row arrays).

const TYPE_LABEL = { pick_one: 'Pick One', pick_many: 'Pick Many', number: 'Number', yes_no: 'Yes/No' }
const RULE_LABEL = { add_part: 'Add Part', warning: 'Show Warning' }
const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)

/** Parsed condition → the cell text parseCondition() reads back. */
export function conditionToCell(cond) {
  if (!cond) return ''
  if (cond.in) return cond.in.join(', ')
  if (cond.any) return cond.any.join(', ')
  if (cond.between) return `${cond.between[0]}-${cond.between[1]}`
  if (cond.eq != null) return String(cond.eq)
  if (cond.gt != null) return `>${cond.gt}`
  if (cond.gte != null) return `>=${cond.gte}`
  if (cond.lt != null) return `<${cond.lt}`
  if (cond.lte != null) return `<=${cond.lte}`
  return ''
}

/** Answers object → "Q1=Commercial; Q2=3; Q6=Access control, Mobile app" (parseAnswerString's format). */
export function answersToCell(answers, questions) {
  const order = Object.fromEntries(questions.map((q, i) => [q.question_key, i]))
  return Object.entries(answers || {})
    .filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))
    .sort(([a], [b]) => (order[a] ?? 1e9) - (order[b] ?? 1e9))
    .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(', ') : v}`)
    .join('; ')
}

/** { questions, rules, tests } → { sheetName: rows[][] } in the template layout (header row 4). */
export function definitionToSheets({ questions = [], rules = [], tests = [] }, { name = '', version = null } = {}) {
  const qs = [...questions].sort(byOrder)
  const rs = [...rules].sort(byOrder)
  const qKeys = qs.map(q => q.question_key)
  const banner = (title) => [[title], [name ? `${name}${version ? ` · v${version}` : ''} · exported ${new Date().toLocaleDateString()}` : ''], []]
  const maxOpts = Math.max(15, ...qs.map(q => (q.options || []).length))

  const questionsRows = [
    ...banner('Questions'),
    ['Question ID', 'Section', 'Question', 'Answer Type', 'Required?', 'Show Only If Question', 'Show Only If Answer Is', 'Help Text', ...Array.from({ length: maxOpts }, (_, i) => `Option ${i + 1}`)],
    ...qs.map(q => [
      q.question_key, q.section || '', q.text || '', TYPE_LABEL[q.answer_type] || q.answer_type, q.required ? 'Yes' : 'No',
      q.show_if?.question || '', q.show_if ? conditionToCell(q.show_if.condition) : '', q.help_text || '',
      ...(q.answer_type === 'pick_one' || q.answer_type === 'pick_many' ? (q.options || []) : []),
    ]),
  ]

  const rulesRows = [
    ...banner('Rules'),
    ['Rule ID', 'Rule Type', 'Product Line', 'Catalog SKU', 'Qty', 'Warning / Rep Note', 'Description', ...qKeys],
    ['', '', '', '', '', '', '', ...qs.map(q => q.text || '')],
    ...rs.map(r => [
      r.rule_key, RULE_LABEL[r.rule_type] || r.rule_type, r.product_line || '',
      r.rule_type === 'add_part' ? (r.sku || '') : '', r.rule_type === 'add_part' ? (r.qty_expr || '') : '',
      r.message || '', '',
      ...qKeys.map(k => conditionToCell(r.conditions?.[k])),
    ]),
  ]

  const testRows = []
  for (const t of [...tests].sort((a, b) => String(a.test_key).localeCompare(String(b.test_key), undefined, { numeric: true }))) {
    const answers = answersToCell(t.answers, qs)
    const expected = t.expected?.length ? t.expected : [{ sku: '', qty: '' }]
    expected.forEach((e, i) => testRows.push(i === 0 ? [t.test_key, t.scenario || '', answers, e.sku || '', e.qty ?? ''] : [t.test_key, '', '', e.sku || '', e.qty ?? '']))
  }

  return {
    Questions: questionsRows,
    Rules: rulesRows,
    'Test Cases': [...banner('Test Cases'), ['Test ID', 'Scenario', 'Answers', 'Expected SKU', 'Expected Qty'], ...testRows],
  }
}

const COLS = {
  Questions: [11, 15, 52, 11, 10, 12, 24, 44],
  Rules: [9, 13, 18, 14, 22, 50, 30],
  'Test Cases': [8, 36, 90, 14, 12],
}

/** Build an .xlsx (Uint8Array) with SheetJS. */
export function buildWorkbook(XLSX, sheets) {
  const wb = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    const width = Math.max(...rows.map(r => r.length))
    ws['!cols'] = Array.from({ length: width }, (_, i) => ({ wch: COLS[name][i] ?? 18 }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}
