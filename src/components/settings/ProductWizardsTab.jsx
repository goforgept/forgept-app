import { useCallback, useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { useProfile } from '../../context/ProfileContext'
import { nativeDownload } from '../../nativeDownload'
import { importWizard, LIMITS } from '../../lib/productWizard/importWorkbook'
import { fetchCatalog, workbookToSheets, fetchWizards, saveDraftVersion, publishVersion, unpublishVersion, deleteWizard, fetchVersionDefinition } from '../../lib/productWizard/api'
import { validateDefinition } from '../../lib/productWizard/validate'
import WizardEditor from './WizardEditor'
import { definitionToSheets, buildWorkbook } from '../../lib/productWizard/exportWorkbook'

const TEMPLATE_URL = '/templates/ForgePt-Product-Wizard-Template.xlsx'
const inputClass = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'
const STATUS = {
  published: 'bg-green-500/15 text-green-500',
  draft: 'bg-yellow-500/15 text-yellow-500',
  archived: 'bg-fp-inset text-fp-muted',
}

/**
 * Settings → Product Wizards (manufacturer admins). Import a wizard from the Excel template, review the
 * validation preview, save it as a draft and publish it. Reps run published wizards from a proposal's BOM.
 */
export default function ProductWizardsTab() {
  const { profile } = useProfile()
  const orgId = profile?.org_id
  const [wizards, setWizards] = useState([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState(null)
  const [hasTemplate, setHasTemplate] = useState(false)
  // Import flow: { wizardId|null, name, category, fileName, parsed, busy }
  const [imp, setImp] = useState(null)
  // In-app editor: { wizard } (null wizard = build a new one from scratch). Snapshot, so list reloads don't reset it.
  const [editing, setEditing] = useState(null)

  const flash = (text, error = false) => { setMsg({ text, error }); if (!error) setTimeout(() => setMsg(null), 4000) }

  const load = useCallback(async () => {
    if (!orgId) return
    try { setWizards(await fetchWizards(orgId)) }
    catch (e) { flash(`Could not load wizards: ${e.message}`, true) }
    finally { setLoading(false) }
  }, [orgId])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    fetch(TEMPLATE_URL, { method: 'HEAD' }).then(r => setHasTemplate(r.ok && !(r.headers.get('content-type') || '').includes('text/html'))).catch(() => {})
  }, [])

  // nativeDownload works on web and in the iOS/Android apps (a plain <a download> doesn't in the app)
  const downloadTemplate = async () => {
    try {
      const res = await fetch(TEMPLATE_URL)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await nativeDownload('ForgePt Product Wizard Template.xlsx', new Uint8Array(await res.arrayBuffer()),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    } catch (e) { flash(`Could not download the template: ${e.message}`, true) }
  }

  const readFile = async (file) => {
    if (!file) return
    if (!/\.xlsx$/i.test(file.name)) return flash('Upload the wizard template as an .xlsx file.', true)
    if (file.size > LIMITS.fileBytes) return flash('That file is over 5 MB. The wizard template should be much smaller.', true)
    setImp(prev => ({ ...prev, busy: true, parsed: null, fileName: file.name }))
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { cellFormula: false, cellHTML: false })
      const catalog = await fetchCatalog(orgId)
      const parsed = importWizard(workbookToSheets(XLSX, wb), catalog)
      setImp(prev => ({ ...prev, busy: false, parsed }))
    } catch (e) {
      setImp(prev => ({ ...prev, busy: false }))
      flash(`Could not read that file: ${e.message}`, true)
    }
  }

  const save = async () => {
    if (!imp?.parsed || imp.parsed.errors.length) return
    if (!imp.wizardId && !imp.name?.trim()) return flash('Give the wizard a name.', true)
    setImp(prev => ({ ...prev, busy: true }))
    try {
      const res = await saveDraftVersion({ orgId, wizardId: imp.wizardId, name: imp.name, productCategory: imp.category, fileName: imp.fileName, parsed: imp.parsed })
      setImp(null)
      flash(`Saved as draft v${res.version}. Publish it to let reps use it.`)
      load()
    } catch (e) {
      setImp(prev => ({ ...prev, busy: false }))
      flash(`Could not save: ${e.message}`, true)
    }
  }

  const doPublish = async (w, v) => {
    // Re-check before going live: the catalog may have changed since the draft was saved
    try {
      const [def, catalog] = await Promise.all([fetchVersionDefinition(v.id), fetchCatalog(orgId)])
      const { errors } = validateDefinition(def, new Map(catalog.map(p => [p.id, p])))
      if (errors.length) return flash(`v${v.version} has ${errors.length} problem${errors.length === 1 ? '' : 's'} (e.g. ${errors[0].where}: ${errors[0].message}). Click Edit to fix them.`, true)
    } catch (e) { return flash(`Could not check the wizard: ${e.message}`, true) }
    const cur = w.versions.find(x => x.status === 'published')
    if (!window.confirm(`Publish v${v.version} of "${w.name}"?${cur ? `\n\nv${cur.version} will be archived. Quotes already built with it don't change.` : ''}`)) return
    try { await publishVersion(w.id, v.id); flash(`v${v.version} is live for reps.`); load() }
    catch (e) { flash(e.message, true) }
  }
  // Excel export in the template layout (can be edited and uploaded again as a new version)
  const doExport = async (w, v) => {
    try {
      const def = await fetchVersionDefinition(v.id)
      const bytes = buildWorkbook(XLSX, definitionToSheets(def, { name: w.name, version: v.version }))
      const safe = w.name.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'Product Wizard'
      await nativeDownload(`${safe} v${v.version}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    } catch (e) { flash(`Could not export: ${e.message}`, true) }
  }
  const doUnpublish = async (w, v) => {
    if (!window.confirm(`Stop reps from using "${w.name}"? Quotes already built with it don't change.`)) return
    try { await unpublishVersion(v.id); flash('Unpublished.'); load() }
    catch (e) { flash(e.message, true) }
  }
  const doDelete = async (w) => {
    if (!window.confirm(`Delete "${w.name}" and all its versions?\n\nParts already added to proposals stay, but the record of which answers built them is removed. This can't be undone.`)) return
    try { await deleteWizard(w.id); flash('Wizard deleted.'); load() }
    catch (e) { flash(e.message, true) }
  }

  if (profile?.organizations?.org_type !== 'manufacturer') return null

  if (editing) {
    return <WizardEditor orgId={orgId} wizard={editing.wizard} onSaved={load} onClose={() => { setEditing(null); load() }} />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-fp-text font-bold text-lg">Product Wizards</h3>
          <p className="text-fp-muted text-sm mt-0.5 max-w-xl">
            Reps answer a few questions and get a complete parts list. Build the questions and rules here, or fill in the Excel template and upload it.
            Publish a wizard to let reps run it from a proposal's parts list.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasTemplate && (
            <button onClick={downloadTemplate} className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors">↓ Download template</button>
          )}
          {!imp && (<>
            <button onClick={() => setImp({ wizardId: null, name: '', category: '', fileName: '', parsed: null, busy: false })}
              className="bg-fp-inset text-fp-text px-4 py-2 rounded-lg text-sm hover:bg-fp-hover transition-colors">↑ Upload Excel</button>
            <button onClick={() => setEditing({ wizard: null })}
              className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">+ New wizard</button>
          </>)}
        </div>
      </div>

      {msg && <p className={`text-sm ${msg.error ? 'text-red-400' : 'text-green-500'}`}>{msg.text}</p>}

      {imp && (
        <ImportPanel imp={imp} setImp={setImp} wizards={wizards} onFile={readFile} onSave={save} onCancel={() => setImp(null)} />
      )}

      {loading ? (
        <p className="text-fp-muted text-sm">Loading…</p>
      ) : wizards.length === 0 ? (
        !imp && <p className="text-fp-muted text-sm">No wizards yet. Click <span className="text-fp-text">New wizard</span> to build one, or upload a filled-in Excel template.</p>
      ) : (
        <div className="space-y-3">
          {wizards.map(w => {
            const published = w.versions.find(v => v.status === 'published')
            const latest = w.versions[0]
            return (
              <div key={w.id} className="bg-fp-card border border-fp-border rounded-xl p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-fp-text font-semibold">{w.name}</p>
                    <p className="text-fp-muted text-xs mt-0.5">
                      {w.product_category ? `${w.product_category} · ` : ''}
                      {published ? `Live: v${published.version}` : 'Not published'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {latest && (
                      <button onClick={() => setEditing({ wizard: w })} className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs hover:bg-fp-hover transition-colors">
                        ✎ Edit{latest.status === 'draft' ? ` draft v${latest.version}` : ''}
                      </button>
                    )}
                    <button onClick={() => setImp({ wizardId: w.id, name: w.name, category: '', fileName: '', parsed: null, busy: false })}
                      className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs hover:bg-fp-hover transition-colors">↑ Upload new version</button>
                    {latest && latest.status === 'draft' && (
                      <button onClick={() => doPublish(w, latest)} className="bg-fp-brand text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] transition-colors">Publish v{latest.version}</button>
                    )}
                    {(published || latest) && (
                      <button onClick={() => doExport(w, published || latest)} title="Download as Excel (same layout as the template)"
                        className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-xs hover:bg-fp-hover transition-colors">↓ Export v{(published || latest).version}</button>
                    )}
                    {published && (
                      <button onClick={() => doUnpublish(w, published)} className="text-fp-muted hover:text-fp-text text-xs px-2">Unpublish</button>
                    )}
                    <button onClick={() => doDelete(w)} className="text-fp-muted hover:text-red-400 text-xs px-2">Delete</button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 mt-3">
                  {w.versions.map(v => (
                    <span key={v.id} className={`text-xs px-2 py-0.5 rounded ${STATUS[v.status]}`} title={v.source_file_name || ''}>
                      v{v.version} · {v.status}
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ImportPanel({ imp, setImp, wizards, onFile, onSave, onCancel }) {
  const [drag, setDrag] = useState(false)
  const p = imp.parsed
  const existing = imp.wizardId ? wizards.find(w => w.id === imp.wizardId) : null
  return (
    <div className="bg-fp-card border border-fp-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-fp-text font-semibold">{existing ? `New version of "${existing.name}"` : 'New wizard'}</h4>
        <button onClick={onCancel} className="text-fp-muted hover:text-fp-text text-sm">Cancel</button>
      </div>

      {!existing && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-fp-muted text-xs">Wizard name <span className="text-[#C8622A]">*</span>
            <input id="wizard-name" value={imp.name} maxLength={200} onChange={e => setImp(prev => ({ ...prev, name: e.target.value }))} placeholder="e.g. Intercom system" className={`${inputClass} mt-1`} />
          </label>
          <label className="text-fp-muted text-xs">Product category
            <input id="wizard-category" value={imp.category} maxLength={200} onChange={e => setImp(prev => ({ ...prev, category: e.target.value }))} placeholder="e.g. Intercom" className={`${inputClass} mt-1`} />
          </label>
        </div>
      )}

      <label
        onDragOver={e => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]) }}
        className={`block border-2 border-dashed rounded-xl px-4 py-6 text-center cursor-pointer transition-colors ${drag ? 'border-fp-brand bg-fp-brand/5' : 'border-fp-border hover:border-fp-brand/50'}`}>
        <input type="file" accept=".xlsx" className="hidden" onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }} />
        <p className="text-fp-text text-sm">{imp.busy && !p ? 'Reading…' : imp.fileName ? imp.fileName : 'Drop the filled-in template here, or click to choose it'}</p>
        <p className="text-fp-muted text-xs mt-1">.xlsx · Questions, Rules and Test Cases sheets</p>
      </label>

      {p && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span className="text-fp-text"><b>{p.counts.questions}</b> <span className="text-fp-muted">questions</span></span>
            <span className="text-fp-text"><b>{p.counts.rules}</b> <span className="text-fp-muted">rules</span></span>
            <span className="text-fp-text"><b>{p.counts.productLines}</b> <span className="text-fp-muted">product lines</span></span>
            <span className={p.counts.tests && p.counts.testsPassed < p.counts.tests ? 'text-yellow-500' : 'text-fp-text'}>
              <b>{p.counts.testsPassed}/{p.counts.tests}</b> <span className="text-fp-muted">tests passed</span>
            </span>
          </div>

          {p.errors.length > 0 && (
            <IssueList tone="error" title={`${p.errors.length} error${p.errors.length === 1 ? '' : 's'}. Fix these in the file and upload it again.`} items={p.errors} />
          )}
          {p.warnings.length > 0 && (
            <IssueList tone="warn" title={`${p.warnings.length} warning${p.warnings.length === 1 ? '' : 's'}. You can still save.`} items={p.warnings} />
          )}
          {p.errors.length === 0 && p.warnings.length === 0 && (
            <p className="text-green-500 text-sm">Everything checks out.</p>
          )}

          <div className="flex justify-end gap-2">
            <button onClick={onSave} disabled={imp.busy || p.errors.length > 0 || (!existing && !imp.name?.trim())}
              className="bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
              {imp.busy ? 'Saving…' : 'Save as draft'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function IssueList({ tone, title, items }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, 12)
  const color = tone === 'error' ? 'text-red-400' : 'text-yellow-500'
  return (
    <div className="bg-fp-inset rounded-lg p-3">
      <p className={`text-sm font-medium ${color}`}>{title}</p>
      <ul className="mt-2 space-y-1">
        {shown.map((it, i) => (
          <li key={i} className="text-xs text-fp-text"><span className="text-fp-muted">{it.where}:</span> {it.message}</li>
        ))}
      </ul>
      {items.length > 12 && (
        <button onClick={() => setAll(a => !a)} className="text-xs text-[#C8622A] mt-2">{all ? 'Show fewer' : `Show all ${items.length}`}</button>
      )}
    </div>
  )
}
