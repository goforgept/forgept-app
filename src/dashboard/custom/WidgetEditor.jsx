// Edit one widget on the dashboard: built widgets open the builder; built-in widgets get a
// short form (rename it, give it its own time range) with a live preview.
import { useState } from 'react'
import { DashContext, ItemContext, useDash } from '../context'
import { WIDGETS, sanitizeOpts } from '../registry'
import { PERIODS } from '../util'
import { WidgetBuilder } from './WidgetBuilder'

const field = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'

function BaseWidgetSettings({ item, onSave, onCancel }) {
  const def = WIDGETS[item.type]
  const ctx = useDash()
  const [title, setTitle] = useState(item.opts?.title || '')
  const [period, setPeriod] = useState(item.opts?.period || '')
  const opts = sanitizeOpts(item.type, { title, period })
  const previewCtx = opts?.period && ctx.forPeriod ? ctx.forPeriod(opts.period) : ctx
  const Comp = def.component

  return (
    <div className="fixed inset-0 z-[70] flex items-start md:items-center justify-center bg-black/60 p-0 md:p-6" role="dialog" aria-modal="true" aria-labelledby="ws-title">
      <div className="bg-fp-card border border-fp-border md:rounded-2xl w-full max-w-4xl h-full md:h-auto md:max-h-[92vh] flex flex-col shadow-2xl"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <header className="px-5 py-4 border-b border-fp-border">
          <h2 id="ws-title" className="text-fp-text font-bold">Adjust “{def.title}”</h2>
          <p className="hidden sm:block text-fp-muted text-xs mt-0.5">{def.desc}</p>
        </header>

        <div className="flex-1 overflow-y-auto grid md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-6 px-5 py-5">
          <div className="flex flex-col gap-5 min-w-0">
            {!def.noTitle && (
              <div className="flex flex-col gap-2">
                <label htmlFor="ws-name" className="text-fp-text text-sm font-semibold">Name</label>
                <input id="ws-name" className={field} maxLength={60} value={title} placeholder={def.title}
                  onChange={e => setTitle(e.target.value)} />
                <p className="text-fp-muted text-xs">Leave blank to keep the standard name.</p>
              </div>
            )}
            {def.period && (
              <div className="flex flex-col gap-2">
                <label htmlFor="ws-period" className="text-fp-text text-sm font-semibold">Time range</label>
                <select id="ws-period" className={field} value={period} onChange={e => setPeriod(e.target.value)}>
                  <option value="">Follow the dashboard ({PERIODS[ctx.period]})</option>
                  {Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <p className="text-fp-muted text-xs">Pick one to keep this widget on its own range, e.g. pipeline for the year while the rest shows this month.</p>
              </div>
            )}
            {!def.period && <p className="text-fp-muted text-xs">This widget shows a fixed window, so it has no time range to change.</p>}
          </div>

          <div className="min-w-0 order-first md:order-none flex flex-col gap-2">
            <p className="text-fp-muted text-[11px] font-semibold uppercase tracking-[0.06em]">Preview</p>
            <div className="pointer-events-none select-none" aria-hidden="true">
              <DashContext.Provider value={previewCtx}>
                <ItemContext.Provider value={{ ...item, opts }}><Comp widget={{ ...item, opts }} /></ItemContext.Provider>
              </DashContext.Provider>
            </div>
          </div>
        </div>

        <footer className="flex items-center gap-2 px-5 py-4 border-t border-fp-border">
          {(item.opts?.title || item.opts?.period) && (
            <button type="button" onClick={() => { setTitle(''); setPeriod('') }} className="text-fp-muted hover:text-fp-text text-sm font-semibold px-2 py-2 mr-auto">Reset</button>
          )}
          <div className="flex gap-2 flex-1 md:flex-none md:ml-auto">
            <button type="button" onClick={onCancel} className="flex-1 md:flex-none h-11 md:h-10 px-4 rounded-lg border border-fp-border text-fp-text text-sm font-semibold hover:bg-fp-hover">Cancel</button>
            <button type="button" onClick={() => onSave({ ...item, opts })} className="flex-1 md:flex-none h-11 md:h-10 px-5 rounded-lg bg-fp-brand text-white text-sm font-semibold hover:opacity-90">Save</button>
          </div>
        </footer>
      </div>
    </div>
  )
}

/** item: the layout item, or null for a brand-new built widget. onSave gets the updated item. */
export function WidgetEditor({ item, env, onSave, onCancel }) {
  if (!item || item.type === 'custom') {
    return (
      <WidgetBuilder env={env} initial={item?.cfg || null} onCancel={onCancel}
        onSave={(cfg) => onSave(item ? { ...item, cfg } : { type: 'custom', w: cfg.display === 'number' ? 3 : 6, cfg })} />
    )
  }
  return <BaseWidgetSettings item={item} onSave={onSave} onCancel={onCancel} />
}
