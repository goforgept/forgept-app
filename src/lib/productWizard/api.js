// Product Wizard data access (Supabase). RLS does the real enforcement: org-scoped reads,
// writes only for admins of manufacturer orgs, runs only for yourself on your own org's proposals.
import { supabase } from '../../supabase'
import { importableSheetName } from './importWorkbook.js'

/** All active catalog products for the org (paged past the 1000-row API limit). */
export async function fetchCatalog(orgId) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('products')
      .select('id, part_number, name, description, category, unit, msrp, your_cost, default_markup_percent, discountable, is_subscription, term_months')
      .eq('org_id', orgId).eq('active', true).order('id').range(from, from + 999)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < 1000) break
    if (from > 100000) break
  }
  return out
}

/** Workbook → { sheetName: string[][] } with every row anchored at A1 (so "row 4" is always row 4). */
export function workbookToSheets(XLSX, workbook) {
  const sheets = {}
  for (const name of workbook.SheetNames) {
    if (!importableSheetName(name)) continue
    const ws = workbook.Sheets[name]
    if (!ws || !ws['!ref']) { sheets[name] = []; continue }
    const r = XLSX.utils.decode_range(ws['!ref'])
    sheets[name] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, range: { s: { r: 0, c: 0 }, e: r.e } })
  }
  return sheets
}

/** Wizards with their versions, newest version first. */
export async function fetchWizards(orgId) {
  const { data, error } = await supabase.from('product_wizards')
    .select('id, name, product_category, created_at, product_wizard_versions(id, version, status, published_at, created_at, source_file_name)')
    .eq('org_id', orgId).order('name')
  if (error) throw error
  return (data || []).map(w => ({ ...w, versions: [...(w.product_wizard_versions || [])].sort((a, b) => b.version - a.version) }))
}

const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

/**
 * Save an imported definition as a new DRAFT version (creating the wizard if wizardId is null).
 * Not a DB transaction, so on any failure it removes what it created.
 */
export async function saveDraftVersion({ orgId, wizardId = null, name, productCategory, fileName, parsed }) {
  let createdWizard = null, versionId = null
  try {
    if (!wizardId) {
      const { data, error } = await supabase.from('product_wizards')
        .insert({ org_id: orgId, name: name.trim().slice(0, 200), product_category: (productCategory || '').trim().slice(0, 200) || null })
        .select('id').single()
      if (error) throw error
      wizardId = createdWizard = data.id
    }
    const { data: last } = await supabase.from('product_wizard_versions').select('version')
      .eq('wizard_id', wizardId).order('version', { ascending: false }).limit(1)
    const version = (last?.[0]?.version || 0) + 1
    const { data: v, error: vErr } = await supabase.from('product_wizard_versions')
      .insert({ org_id: orgId, wizard_id: wizardId, version, status: 'draft', source_file_name: (fileName || '').slice(0, 300) || null })
      .select('id, version').single()
    if (vErr) throw vErr
    versionId = v.id
    const base = { org_id: orgId, version_id: versionId }
    const q = parsed.questions.map(x => ({ ...base, question_key: x.question_key, sort_order: x.sort_order, section: x.section || null, text: x.text,
      answer_type: x.answer_type, required: !!x.required, options: x.options || [], show_if: x.show_if || null, help_text: x.help_text || null }))
    const r = parsed.rules.map(x => ({ ...base, rule_key: x.rule_key, sort_order: x.sort_order, rule_type: x.rule_type, product_line: x.product_line || null,
      product_id: x.product_id || null, sku: x.sku || null, qty_expr: x.qty_expr || null, message: x.message || null, conditions: x.conditions || {} }))
    const t = parsed.tests.map(x => ({ ...base, test_key: x.test_key, scenario: x.scenario || null, answers: x.answers || {}, expected: x.expected || [] }))
    for (const [table, rows] of [['wizard_questions', q], ['wizard_rules', r], ['wizard_tests', t]]) {
      for (const part of chunks(rows, 500)) {
        const { error } = await supabase.from(table).insert(part)
        if (error) throw error
      }
    }
    return { wizardId, versionId, version: v.version }
  } catch (e) {
    if (versionId) await supabase.from('product_wizard_versions').delete().eq('id', versionId)
    if (createdWizard) await supabase.from('product_wizards').delete().eq('id', createdWizard)
    throw e
  }
}

/**
 * Save what the in-app editor built. Published/archived versions are never changed: editing them saves a
 * NEW draft. Editing a draft replaces it (the new copy is written first, then the old draft is removed and
 * the new one takes its version number), so a failed save never loses the previous draft.
 * def = { questions, rules, tests } in editor order. Returns { wizardId, versionId, version, status: 'draft' }.
 */
export async function saveEditedDefinition({ orgId, wizardId = null, name, productCategory, baseVersion = null, def, catalogById }) {
  const questions = def.questions.map((q, i) => ({ ...q, sort_order: i + 1, text: String(q.text || '').trim(), section: String(q.section || '').trim(),
    options: q.answer_type === 'pick_one' || q.answer_type === 'pick_many' ? (q.options || []).map(o => String(o).trim()).filter(Boolean) : [] }))
  const rules = def.rules.map((r, i) => {
    const prod = r.product_id ? catalogById?.get(r.product_id) : null
    return { ...r, sort_order: i + 1, sku: prod?.part_number || r.sku || null, message: String(r.message || '').trim() || null,
      conditions: Object.fromEntries(Object.entries(r.conditions || {}).filter(([, c]) => c)) }
  })
  if (wizardId) {
    const { error } = await supabase.from('product_wizards')
      .update({ name: name.trim().slice(0, 200), product_category: (productCategory || '').trim().slice(0, 200) || null }).eq('id', wizardId)
    if (error) throw error
  }
  const saved = await saveDraftVersion({ orgId, wizardId, name, productCategory, fileName: null, parsed: { questions, rules, tests: def.tests || [] } })
  if (baseVersion?.status === 'draft' && baseVersion.id !== saved.versionId) {
    const { error: dErr } = await supabase.from('product_wizard_versions').delete().eq('id', baseVersion.id).eq('status', 'draft')
    if (!dErr) {
      const { error: nErr } = await supabase.from('product_wizard_versions').update({ version: baseVersion.version }).eq('id', saved.versionId)
      if (!nErr) saved.version = baseVersion.version
    }
  }
  return { ...saved, status: 'draft' }
}

/** Publish a version: the wizard's current published version is archived first (only one may be published). */
export async function publishVersion(wizardId, versionId) {
  const { error: aErr } = await supabase.from('product_wizard_versions')
    .update({ status: 'archived' }).eq('wizard_id', wizardId).eq('status', 'published').neq('id', versionId)
  if (aErr) throw aErr
  const { data, error } = await supabase.from('product_wizard_versions')
    .update({ status: 'published', published_at: new Date().toISOString() }).eq('id', versionId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('You don\'t have permission to publish this wizard')
}

export async function unpublishVersion(versionId) {
  const { error } = await supabase.from('product_wizard_versions').update({ status: 'archived' }).eq('id', versionId)
  if (error) throw error
}

export async function deleteWizard(wizardId) {
  const { data, error } = await supabase.from('product_wizards').delete().eq('id', wizardId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('You don\'t have permission to delete this wizard')
}

/** Every row of a version's child table, paged past the 1000-row API limit. */
async function fetchAllRows(table, versionId) {
  const out = []
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').eq('version_id', versionId)
      .order(table === 'wizard_tests' ? 'test_key' : 'sort_order').order('id').range(from, from + 999)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Questions, rules and tests for one version. */
export async function fetchVersionDefinition(versionId) {
  const [questions, rules, tests] = await Promise.all(['wizard_questions', 'wizard_rules', 'wizard_tests'].map(t => fetchAllRows(t, versionId)))
  return { questions, rules, tests }
}
