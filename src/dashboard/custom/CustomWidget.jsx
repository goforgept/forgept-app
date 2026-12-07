// A widget someone built: settings in, card out. Reads only what the dashboard already loaded.
import { useMemo } from 'react'
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, Cell, CartesianGrid } from 'recharts'
import { useDash } from '../context'
import { Card, Empty, Donut, LegendRow } from '../ui'
import { SOURCES, compute, fmtValue, sanitizeCfg, autoTitle, colorsFor, rangeText } from './schema'

const axis = { fill: 'var(--fp-muted)', fontSize: 11 }

function Tip({ active, payload, kind }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div className="bg-fp-card border border-fp-border rounded-lg px-3 py-2 text-sm shadow-xl">
      <p className="text-fp-muted text-xs">{r.label}</p>
      <p className="text-fp-text font-semibold tabular-nums">{fmtValue(r.value, kind)}</p>
      {r.n != null && kind !== 'count' && <p className="text-fp-muted text-xs tabular-nums">{r.n.toLocaleString('en-US')} records</p>}
    </div>
  )
}

/** The chart/number/table body. Also used by the builder's live preview. */
export function CustomBody({ cfg, result, compact = false }) {
  const { rows, total, kind, count } = result
  const colors = useMemo(() => colorsFor(cfg, rows), [cfg, rows])
  const height = compact ? 180 : 220

  if (count === 0) return <Empty>Nothing matches these settings yet.</Empty>

  if (cfg.display === 'number') {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-4xl font-bold tabular-nums" style={{ color: 'var(--fp-text)' }}>{fmtValue(total, kind)}</p>
        <p className="text-fp-muted text-xs flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: cfg.color }} aria-hidden="true" />
          {count.toLocaleString('en-US')} {count === 1 ? 'record' : 'records'}
        </p>
      </div>
    )
  }

  if (cfg.display === 'table') {
    const sum = rows.reduce((t, r) => t + (r.value || 0), 0)
    return (
      <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-fp-muted text-xs">
            <th scope="col" className="text-left font-semibold pb-2">{cfg.groupBy === 'month' ? 'Month' : SOURCES[cfg.source].dims[cfg.groupBy]?.label}</th>
            <th scope="col" className="text-right font-semibold pb-2">{result.avg ? 'Average' : 'Value'}</th>
            {!result.avg && <th scope="col" className="text-right font-semibold pb-2 pl-3">Share</th>}
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key} className="border-t border-fp-border/60">
                <td className="py-1.5 pr-3 text-fp-text">
                  <span className="truncate">{r.label}</span>
                </td>
                <td className="py-1.5 text-right text-fp-text font-semibold tabular-nums">{fmtValue(r.value, kind)}</td>
                {!result.avg && <td className="py-1.5 pl-3 text-right text-fp-muted tabular-nums">{sum ? Math.round((r.value || 0) / sum * 100) : 0}%</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  if (cfg.display === 'donut') {
    const segs = rows.filter(r => (r.value || 0) > 0).map(r => ({ key: r.key, label: r.label, value: r.value, color: colors[r.key] }))
    return (
      <div className="flex items-start gap-5 flex-wrap">
        <div className="mx-auto">
          <Donut size={compact ? 150 : 170} segments={segs} ariaLabel={segs.map(s => `${s.label} ${fmtValue(s.value, kind)}`).join(', ')}
            center={<div><p className="text-fp-text text-lg font-bold tabular-nums">{fmtValue(total, kind, true)}</p><p className="text-fp-muted text-[11px]">{result.avg ? 'average' : 'total'}</p></div>} />
        </div>
        <div className="flex-1 min-w-[200px]">
          {segs.map(s => (
            <LegendRow key={s.key} color={s.color} label={s.label} meta={`${total ? Math.round(s.value / total * 100) : 0}%`} value={fmtValue(s.value, kind)} />
          ))}
        </div>
      </div>
    )
  }

  if (cfg.display === 'line') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--fp-border)" strokeOpacity={0.5} />
          <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={12} />
          <YAxis tickFormatter={v => fmtValue(v, kind, true)} tick={axis} axisLine={false} tickLine={false} width={56} />
          <Tooltip content={<Tip kind={kind} />} cursor={{ stroke: 'var(--fp-muted)', strokeDasharray: '3 3' }} />
          <Line type="monotone" dataKey="value" stroke={cfg.color} strokeWidth={2} dot={false}
            activeDot={{ r: 5, stroke: 'var(--fp-card)', strokeWidth: 2 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    )
  }

  // Bar: months run left to right; categories are horizontal bars so long names stay readable
  const byMonth = cfg.groupBy === 'month'
  if (byMonth) {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--fp-border)" strokeOpacity={0.5} />
          <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis tickFormatter={v => fmtValue(v, kind, true)} tick={axis} axisLine={false} tickLine={false} width={56} />
          <Tooltip content={<Tip kind={kind} />} cursor={{ fill: 'var(--fp-hover)' }} />
          <Bar dataKey="value" fill={cfg.color} radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    )
  }
  const barH = Math.max(120, rows.length * 34 + 16)
  return (
    <ResponsiveContainer width="100%" height={barH}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 56, left: 0, bottom: 0 }} barCategoryGap={6}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" tick={{ ...axis, fill: 'var(--fp-text)' }} axisLine={false} tickLine={false} width={120} />
        <Tooltip content={<Tip kind={kind} />} cursor={{ fill: 'var(--fp-hover)' }} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22}
          label={{ position: 'right', fill: 'var(--fp-text)', fontSize: 11, formatter: v => fmtValue(v, kind, true) }}>
          {rows.map(r => <Cell key={r.key} fill={cfg.colors?.[r.key] || cfg.color} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function CustomWidget({ widget }) {
  const { data, period } = useDash()
  const cfg = useMemo(() => sanitizeCfg(widget?.cfg), [widget?.cfg])
  const result = useMemo(() => compute(cfg, data, period), [cfg, data, period])
  const s = SOURCES[cfg.source]
  const sub = [rangeText(cfg, period), cfg.range !== 'all' ? `by ${s.dates[cfg.dateField]?.label.toLowerCase()} date` : null, cfg.statuses.length ? cfg.statuses.join(', ') : null].filter(Boolean).join(' · ')
  return (
    <Card title={cfg.title || autoTitle(cfg)} sub={sub}
      right={cfg.display !== 'number' && result.count > 0 ? <span className="text-fp-muted text-xs tabular-nums">{fmtValue(result.total, result.kind)} {result.avg ? 'avg' : 'total'}</span> : null}>
      <CustomBody cfg={cfg} result={result} />
    </Card>
  )
}
