// Renumber device labels (CAM-01, PTZ-01, …) so they read in order across sheets.
// Only standard PREFIX-NN labels are touched; custom labels are left alone.
import { supabase } from '../supabase'

// Writes new labels; returns how many failed. changes: [{ id, to }]
export async function applyLabels(changes) {
  let failed = 0
  for (let i = 0; i < changes.length; i += 10) {
    const results = await Promise.all(changes.slice(i, i + 10).map(c =>
      supabase.from('drawing_placements').update({ device_address: c.to }).eq('id', c.id).select('id')))
    failed += results.filter(r => r.error || !r.data?.length).length
  }
  return failed
}

const LABEL_RE = /^([A-Z][A-Z0-9]*)-(\d+)$/

export function parseLabel(addr) {
  const m = LABEL_RE.exec((addr || '').trim())
  return m ? { prefix: m[1], num: parseInt(m[2], 10) } : null
}

const fmt = (prefix, n) => `${prefix}-${String(n).padStart(2, '0')}`

const byPlaced = (a, b) =>
  String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id))

// Nearest-next path through the devices, starting at `first` (or the top-left device).
function pathOrder(list, first) {
  const left = [...list]
  if (!left.length) return []
  let cur = first && left.find(p => p.id === first.id)
  if (!cur) cur = left.reduce((best, p) => ((p.x + p.y) < (best.x + best.y) ? p : best), left[0])
  const out = []
  while (cur) {
    out.push(cur)
    left.splice(left.indexOf(cur), 1)
    if (!left.length) break
    const { x, y } = cur
    cur = left.reduce((best, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(best.x - x, best.y - y) ? p : best), left[0])
  }
  return out
}

// Prefixes found in the drawing, with counts — for the "which devices" picker.
export function labelPrefixes(placements) {
  const counts = {}
  for (const p of placements) {
    const l = parseLabel(p.device_address)
    if (l) counts[l.prefix] = (counts[l.prefix] || 0) + 1
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([prefix, count]) => ({ prefix, count }))
}

/**
 * planRenumber
 * sheets:     drawing sheets in page order
 * placements: { id, drawing_sheet_id, device_address, x, y, created_at }
 * order:      'placed' | 'position'
 * prefixes:   which prefixes to renumber (array)
 * startId:    device to start from (optional — its prefix only)
 * mode:       'keep'    → devices before the start keep their numbers, start continues after them
 *             'restart' → start becomes 01, everything else follows (earlier devices go last)
 * Returns every renumbered device: [{ id, sheetId, from, to }] in new-number order.
 */
export function planRenumber({ sheets, placements, order = 'placed', prefixes, startId = null, mode = 'keep' }) {
  const sheetIdx = new Map(sheets.map((s, i) => [s.id, i]))
  const start = startId ? placements.find(p => p.id === startId) : null
  const startLabel = start && parseLabel(start.device_address)
  const wanted = startLabel ? [startLabel.prefix] : prefixes || []
  const result = []

  for (const prefix of wanted) {
    const mine = placements.filter(p =>
      sheetIdx.has(p.drawing_sheet_id) && !String(p.id).startsWith('PEND_') && parseLabel(p.device_address)?.prefix === prefix)
    if (!mine.length) continue

    // Devices in page order, each sheet ordered by placement or by position.
    const perSheet = sheets.map(s => {
      const list = mine.filter(p => p.drawing_sheet_id === s.id)
      if (order === 'position') return pathOrder(list, start && start.drawing_sheet_id === s.id ? start : null)
      return list.sort(byPlaced)
    })

    let before = []
    let after = perSheet.flat()
    let firstNum = 1

    if (start && startLabel?.prefix === prefix) {
      const si = sheetIdx.get(start.drawing_sheet_id)
      const startSheet = perSheet[si]
      const pos = startSheet.findIndex(p => p.id === start.id)
      before = [...perSheet.slice(0, si).flat(), ...startSheet.slice(0, pos)]
      after = [...startSheet.slice(pos), ...perSheet.slice(si + 1).flat()]
      if (mode === 'keep') {
        firstNum = Math.max(0, ...before.map(p => parseLabel(p.device_address).num)) + 1
      } else {
        after = [...after, ...before]
        before = []
      }
    }

    after.forEach((p, i) => {
      result.push({ id: p.id, sheetId: p.drawing_sheet_id, from: p.device_address, to: fmt(prefix, firstNum + i) })
    })
  }
  return result
}
