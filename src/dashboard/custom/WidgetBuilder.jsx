// "Build a widget": pick data, a measure, filters, grouping, a chart type and colors, with a live
// preview from the dashboard's own data. Saves settings only.
import { useEffect, useMemo, useState } from 'react'
import { useDash } from '../context'
import { Card } from '../ui'
import { SOURCES, RANGES, DISPLAYS, SWATCHES, defaultCfg, sanitizeCfg, autoTitle, compute, statusOptions, sourceAllowed, nameMap, colorsFor, needsFor, rangeText } from './schema'
import { CustomBody } from './CustomWidget'

const field = 'w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'
const Label = ({ htmlFor, children }) => <label htmlFor={htmlFor} className="text-fp-text text-sm font-semibold">{children}</label>
const Section = ({ title, children }) => (
  <fieldset className="flex flex-col gap-2 min-w-0">
    <legend className="text-fp-muted text-[11px] font-semibold uppercase tracking-[0.06em] mb-1">{title}</legend>
    {children}
  </fieldset>
)

function Swatches({ value, onPick, label }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {SWATCHES.map(s => (
        <button key={s.hex} type="button" role="radio" aria-checked={value === s.hex} aria-label={s.name} title={s.name}
          onClick={() => onPick(s.hex)}
          className={`w-9 h-9 md:w-7 md:h-7 rounded-full border-2 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-fp-brand ${value === s.hex ? 'border-fp-text scale-110' : 'border-transparent hover:scale-105'}`}
          style={{ background: s.hex }} />
      ))}
    </div>
  )
}

export function WidgetBuilder({ initial, env, onSave, onCancel }) {
  const { data, period, loading, requestSources } = useDash()
  const [cfg, setCfgRaw] = useState(() => sanitizeCfg(initial || defaultCfg()))
  const [colorFor, setColorFor] = useState(null) // group key whose color is being picked
  const setCfg = (patch) => setCfgRaw(c => sanitizeCfg({ ...c, ...patch }))

  // Make sure the chosen source is loaded for the preview
  useEffect(() => { requestSources?.(needsFor(cfg)) }, [cfg.source]) // eslint-disable-line react-hooks/exhaustive-deps

  const s = SOURCES[cfg.source]
  const result = useMemo(() => compute(cfg, data, period), [cfg, data, period])
  const statuses = useMemo(() => statusOptions(cfg, data), [cfg, data])
  const people = useMemo(() => [...nameMap(data.profiles)].sort((a, b) => a[1].localeCompare(b[1])), [data.profiles])
  const categorical = cfg.groupBy !== 'none' && cfg.groupBy !== 'month'
  const colors = useMemo(() => colorsFor(cfg, result.rows), [cfg, result.rows])
  const perGroupColors = categorical && (cfg.display === 'donut' || cfg.display === 'bar')

  const sources = Object.keys(SOURCES).filter(k => sourceAllowed(k, env))
  const groupChoices = [
    ...(cfg.display === 'number' ? [['none', 'Nothing (one number)']] : []),
    ...(cfg.display !== 'donut' ? [['month', 'Month']] : []),
    ...(cfg.display !== 'line' ? Object.entries(s.dims).map(([k, v]) => [k, v.label]) : []),
  ]

  const save = () => {
    // Freeze each group's color so it stays put when the numbers change
    let out = cfg
    if (cfg.display === 'donut' && categorical) {
      const frozen = Object.fromEntries(Object.entries(colors).filter(([k]) => k !== '__other'))
      out = { ...cfg, colors: { ...frozen, ...cfg.colors } }
    }
    onSave(sanitizeCfg(out))
  }

  const sub = [rangeText(cfg, period), cfg.range !== 'all' ? `by ${s.dates[cfg.dateField]?.label.toLowerCase()} date` : null].filter(Boolean).join(' · ')

  return (
    <div className="fixed inset-0 z-[70] flex items-start md:items-center justify-center bg-black/60 p-0 md:p-6" role="dialog" aria-modal="true" aria-labelledby="wb-title">
      <div className="bg-fp-card border border-fp-border md:rounded-2xl w-full max-w-5xl h-full md:h-auto md:max-h-[92vh] flex flex-col shadow-2xl"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-fp-border">
          <div>
            <h2 id="wb-title" className="text-fp-text font-bold">{initial ? 'Edit widget' : 'Build a widget'}</h2>
            <p className="hidden sm:block text-fp-muted text-xs mt-0.5">Shows only data you can already see. The preview updates as you go.</p>
          </div>
          <button type="button" onClick={onCancel} className="hidden md:block text-fp-muted hover:text-fp-text text-sm font-semibold">Cancel</button>
        </header>

        <div className="flex-1 overflow-y-auto grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6 px-5 py-5">
          {/* Settings */}
          <div className="flex flex-col gap-6 min-w-0">
            <Section title="Data">
              <Label htmlFor="wb-source">What to look at</Label>
              <select id="wb-source" className={field} value={cfg.source}
                onChange={e => setCfgRaw(sanitizeCfg({ ...defaultCfg(e.target.value), title: cfg.title, display: cfg.display, color: cfg.color }))}>
                {sources.map(k => <option key={k} value={k}>{SOURCES[k].label}</option>)}
              </select>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-end">
                <div className="flex flex-col gap-2 min-w-0">
                  <Label htmlFor="wb-measure">Measure</Label>
                  <select id="wb-measure" className={field} value={cfg.measure} onChange={e => setCfg({ measure: e.target.value })}>
                    <option value="count">Count of {(s.short || s.label).toLowerCase()}</option>
                    {Object.entries(s.measures).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                  </select>
                </div>
                {cfg.measure !== 'count' && !s.measures[cfg.measure]?.avgOnly && (
                  <div className="inline-flex p-0.5 rounded-lg bg-fp-inset border border-fp-border" role="group" aria-label="Sum or average">
                    {[['sum', 'Total'], ['avg', 'Average']].map(([k, l]) => (
                      <button key={k} type="button" aria-pressed={cfg.agg === k} onClick={() => setCfg({ agg: k })}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold ${cfg.agg === k ? 'bg-fp-card text-fp-text' : 'text-fp-muted'}`}>{l}</button>
                    ))}
                  </div>
                )}
              </div>
            </Section>

            <Section title="Dates">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-2 min-w-0">
                  <Label htmlFor="wb-range">Time range</Label>
                  <select id="wb-range" className={field} value={cfg.range} onChange={e => setCfg({ range: e.target.value })}>
                    {Object.entries(RANGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-2 min-w-0">
                  <Label htmlFor="wb-datefield">Using the date</Label>
                  <select id="wb-datefield" className={field} value={cfg.dateField} onChange={e => setCfg({ dateField: e.target.value })}>
                    {Object.entries(s.dates).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
              </div>
              {cfg.range === 'dashboard' && <p className="text-fp-muted text-xs">Follows the period picker at the top of the dashboard.</p>}
            </Section>

            {(statuses.length > 0 || (s.person && env.isTeam)) && (
              <Section title="Filters">
                {statuses.length > 0 && (
                  <>
                    <p className="text-fp-text text-sm font-semibold">Status <span className="text-fp-muted font-normal">(none picked = all)</span></p>
                    <div className="flex flex-wrap gap-1.5">
                      {statuses.map(st => {
                        const on = cfg.statuses.includes(st)
                        return (
                          <button key={st} type="button" aria-pressed={on}
                            onClick={() => setCfg({ statuses: on ? cfg.statuses.filter(x => x !== st) : [...cfg.statuses, st] })}
                            className={`px-3 rounded-full text-xs font-semibold border py-1.5 ${on ? 'bg-fp-brand text-white border-fp-brand' : 'border-fp-border text-fp-muted hover:text-fp-text'}`}>{st}</button>
                        )
                      })}
                    </div>
                  </>
                )}
                {s.person && env.isTeam && (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="wb-person">{s.person.label}</Label>
                    <select id="wb-person" className={field} value={cfg.person} onChange={e => setCfg({ person: e.target.value })}>
                      <option value="">Everyone</option>
                      {people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    </select>
                  </div>
                )}
              </Section>
            )}

            <Section title="Show as">
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5" role="radiogroup" aria-label="Chart type">
                {Object.entries(DISPLAYS).map(([k, v]) => (
                  <button key={k} type="button" role="radio" aria-checked={cfg.display === k} onClick={() => setCfg({ display: k })}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-semibold ${cfg.display === k ? 'border-fp-brand bg-fp-brand/10 text-fp-text' : 'border-fp-border text-fp-muted hover:text-fp-text'}`}>
                    <span className="text-base leading-none" aria-hidden="true">{v.icon}</span>{v.label}
                  </button>
                ))}
              </div>
              {cfg.display !== 'number' && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-end">
                  <div className="flex flex-col gap-2 min-w-0">
                    <Label htmlFor="wb-group">Group by</Label>
                    <select id="wb-group" className={field} value={cfg.groupBy} onChange={e => setCfg({ groupBy: e.target.value })}>
                      {groupChoices.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                  {categorical && (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="wb-limit">Show top</Label>
                      <select id="wb-limit" className={field} value={cfg.limit} onChange={e => setCfg({ limit: Number(e.target.value) })}>
                        {[5, 8, 10, 20].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </Section>

            <Section title="Color">
              {cfg.display !== 'donut' && <Swatches label="Main color" value={cfg.color} onPick={hex => setCfg({ color: hex })} />}
              {perGroupColors && result.rows.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="text-fp-muted text-xs">{cfg.display === 'donut' ? 'Each slice:' : 'Highlight a bar (optional):'}</p>
                  {result.rows.filter(r => r.key !== '__other').map(r => {
                    const current = cfg.display === 'donut' ? colors[r.key] : (cfg.colors[r.key] || cfg.color)
                    return (
                      <div key={r.key} className="flex flex-col gap-1.5 py-1 border-t border-fp-border/60 first:border-t-0">
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => setColorFor(colorFor === r.key ? null : r.key)} aria-expanded={colorFor === r.key}
                            aria-label={`Change color for ${r.label}`} className="w-8 h-8 md:w-5 md:h-5 rounded-full border border-fp-border shrink-0" style={{ background: current }} />
                          <span className="text-fp-text text-sm truncate flex-1">{r.label}</span>
                          {cfg.colors[r.key] && (
                            <button type="button" className="text-fp-muted hover:text-fp-text text-xs px-2 py-1.5"
                              onClick={() => { const next = { ...cfg.colors }; delete next[r.key]; setCfg({ colors: next }) }}>Reset</button>
                          )}
                        </div>
                        {colorFor === r.key && (
                          <Swatches label={`Color for ${r.label}`} value={current}
                            onPick={hex => { setCfg({ colors: { ...cfg.colors, [r.key]: hex } }); setColorFor(null) }} />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>

            <Section title="Name">
              <Label htmlFor="wb-title">Widget title</Label>
              <input id="wb-title" className={field} maxLength={60} value={cfg.title} placeholder={autoTitle(cfg)}
                onChange={e => setCfgRaw(c => ({ ...c, title: e.target.value.slice(0, 60) }))} />
            </Section>
          </div>

          {/* Preview */}
          <div className="min-w-0 order-first md:order-none md:sticky md:top-0 self-start w-full flex flex-col gap-2">
            <p className="text-fp-muted text-[11px] font-semibold uppercase tracking-[0.06em]">Preview</p>
            <Card title={cfg.title || autoTitle(cfg)} sub={sub}>
              {loading ? <p className="text-fp-muted text-sm py-6">Loading {(s.short || s.label).toLowerCase()}…</p> : <CustomBody cfg={cfg} result={result} compact />}
            </Card>
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2 px-5 py-4 border-t border-fp-border">
          <button type="button" onClick={onCancel} className="flex-1 md:flex-none h-11 md:h-10 px-4 rounded-lg border border-fp-border text-fp-text text-sm font-semibold hover:bg-fp-hover">Cancel</button>
          <button type="button" onClick={save} className="flex-1 md:flex-none h-11 md:h-10 px-5 rounded-lg bg-fp-brand text-white text-sm font-semibold hover:opacity-90">{initial ? 'Save widget' : 'Add to dashboard'}</button>
        </footer>
      </div>
    </div>
  )
}
