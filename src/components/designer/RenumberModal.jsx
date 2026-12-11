import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../supabase'
import { planRenumber, labelPrefixes, parseLabel, applyLabels } from '../../lib/renumberDevices'

const optBtn = (on) => `flex-1 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors text-left ${
  on ? 'border-[#C8622A] bg-[#C8622A]/10 text-white' : 'border-[#2a3d55] text-[#8A9AB0] hover:text-white'}`

export default function RenumberModal({ sheets, selectedPlacementId, onClose, onApplied }) {
  const [placements, setPlacements] = useState(null)
  const [order, setOrder]     = useState('placed')
  const [startId, setStartId] = useState(selectedPlacementId || '')
  const [mode, setMode]       = useState('keep')
  const [prefix, setPrefix]   = useState('all')
  const [saving, setSaving]   = useState(false)
  const [err, setErr]         = useState(null)

  useEffect(() => {
    supabase.from('drawing_placements')
      .select('id, drawing_sheet_id, device_address, x, y, created_at')
      .in('drawing_sheet_id', sheets.map(s => s.id))
      .then(({ data, error }) => {
        if (error) setErr('Could not load devices. Check your connection and try again.')
        setPlacements(data || [])
      })
  }, [sheets])

  const sheetName = useMemo(() => Object.fromEntries(sheets.map(s => [s.id, s.name])), [sheets])
  const prefixes  = useMemo(() => labelPrefixes(placements || []), [placements])
  const labeled   = useMemo(() => {
    const idx = new Map(sheets.map((s, i) => [s.id, i]))
    return (placements || []).filter(p => parseLabel(p.device_address))
      .sort((a, b) => (idx.get(a.drawing_sheet_id) - idx.get(b.drawing_sheet_id)) ||
        a.device_address.localeCompare(b.device_address, undefined, { numeric: true }))
  }, [placements, sheets])
  const start = labeled.find(p => p.id === startId) || null
  const plan = (m) => planRenumber({
    sheets, placements: placements || [], order, startId: start?.id || null, mode: m,
    prefixes: prefix === 'all' ? prefixes.map(p => p.prefix) : [prefix],
  })
  // Only ask keep-vs-restart when there are devices before the start.
  const startMidway = !!start && JSON.stringify(plan('keep')) !== JSON.stringify(plan('restart'))
  const changes = plan(startMidway ? mode : 'keep').filter(c => c.from !== c.to)

  const sentOut = sheets.some(s => s.status && s.status !== 'draft')

  const apply = async () => {
    setSaving(true); setErr(null)
    const failed = await applyLabels(changes)
    setSaving(false)
    if (failed) setErr(`${failed} of ${changes.length} devices didn't update. Try again, or use Undo.`)
    onApplied(changes, failed)
    if (!failed) onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
      <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-2xl p-5 w-full max-w-lg max-h-[90vh] flex flex-col">
        <h3 className="text-white font-bold text-base">Renumber Devices</h3>
        <p className="text-[#8A9AB0] text-xs mt-1 mb-4">Puts device labels back in order across all sheets. Custom labels (like “LOBBY-ENT”) are left alone.</p>

        {!placements ? <p className="text-[#8A9AB0] text-sm py-6 text-center">Loading devices…</p>
        : !labeled.length ? <p className="text-[#8A9AB0] text-sm py-6 text-center">No numbered devices on this drawing yet.</p>
        : <div className="space-y-4 overflow-y-auto min-h-0">
          <div>
            <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Order</p>
            <div className="flex gap-2">
              <button onClick={() => setOrder('placed')} className={optBtn(order === 'placed')}>
                Placement order<span className="block font-normal text-[11px] text-[#8A9AB0] mt-0.5">The order devices were added</span>
              </button>
              <button onClick={() => setOrder('position')} className={optBtn(order === 'position')}>
                Position on page<span className="block font-normal text-[11px] text-[#8A9AB0] mt-0.5">Nearest device next, like walking the floor</span>
              </button>
            </div>
          </div>

          <div>
            <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Start at</p>
            <select value={startId} onChange={e => setStartId(e.target.value)}
              className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
              <option value="">Beginning of the drawing</option>
              {labeled.map(p => <option key={p.id} value={p.id}>{p.device_address} · {sheetName[p.drawing_sheet_id]}</option>)}
            </select>
            <p className="text-[#8A9AB0] text-[11px] mt-1">Tip: select a device on the drawing before opening this, and it’s picked for you.</p>
          </div>

          {startMidway && (
            <div className="flex gap-2">
              <button onClick={() => setMode('keep')} className={optBtn(mode === 'keep')}>
                Keep earlier devices<span className="block font-normal text-[11px] text-[#8A9AB0] mt-0.5">Earlier pages stay as they are; {start.device_address} picks up after them</span>
              </button>
              <button onClick={() => setMode('restart')} className={optBtn(mode === 'restart')}>
                Start over here<span className="block font-normal text-[11px] text-[#8A9AB0] mt-0.5">{start.device_address} becomes 01; everything else follows</span>
              </button>
            </div>
          )}

          {!start && prefixes.length > 1 && (
            <div>
              <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Devices</p>
              <select value={prefix} onChange={e => setPrefix(e.target.value)}
                className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]">
                <option value="all">All types (each type counts separately)</option>
                {prefixes.map(p => <option key={p.prefix} value={p.prefix}>{p.prefix} only ({p.count})</option>)}
              </select>
            </div>
          )}
          {start && <p className="text-[#8A9AB0] text-[11px]">Only {parseLabel(start.device_address).prefix} devices are renumbered.</p>}

          {sentOut && (
            <p className="text-yellow-400 text-xs bg-yellow-900/20 border border-yellow-800/40 rounded-lg px-3 py-2">
              Some sheets are already approved or sent. Copies you’ve shared will show the old numbers.
            </p>
          )}

          <div>
            <p className="text-[#8A9AB0] text-xs font-semibold mb-1.5">Preview · {changes.length ? `${changes.length} device${changes.length === 1 ? '' : 's'} will change` : 'already in order'}</p>
            {changes.length > 0 && (
              <div className="bg-[#0F1C2E] rounded-lg border border-[#2a3d55] max-h-48 overflow-y-auto divide-y divide-[#2a3d55]">
                {changes.map(c => (
                  <div key={c.id} className="flex items-center justify-between px-3 py-1.5 text-xs">
                    <span className="text-[#8A9AB0] truncate mr-2">{sheetName[c.sheetId]}</span>
                    <span className="tabular-nums whitespace-nowrap"><span className="text-[#8A9AB0]">{c.from}</span><span className="text-[#8A9AB0] mx-1.5">→</span><span className="text-white font-semibold">{c.to}</span></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>}

        {err && <p className="text-red-400 text-xs mt-3">{err}</p>}
        <div className="flex gap-2 mt-4">
          <button onClick={onClose} className="flex-1 px-4 py-2 bg-[#0F1C2E] text-[#8A9AB0] text-sm font-semibold rounded-lg border border-[#2a3d55] hover:text-white">Cancel</button>
          <button onClick={apply} disabled={saving || !changes.length}
            className="flex-1 px-4 py-2 bg-[#C8622A] text-white text-sm font-semibold rounded-lg hover:bg-[#b5571f] disabled:opacity-40 disabled:cursor-not-allowed">
            {saving ? 'Renumbering…' : `Renumber ${changes.length || ''}`.trim()}
          </button>
        </div>
      </div>
    </div>
  )
}
