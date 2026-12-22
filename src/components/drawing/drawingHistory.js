import { useCallback, useRef, useState } from 'react'
import { supabase } from '../../supabase'

// Undo / redo for the Designer canvas.
// Each history entry is { label, undo: async fn, redo: async fn }. Entries are
// built from snapshots taken at the time of the change, so undo restores rows
// exactly (same ids) instead of guessing.

export const PLACEMENT_SELECT = '*, global_products(id, name, part_number, manufacturer, category, industry, specs, accessories, description)'

const MAX_STEPS = 50

// Joined / client-only keys that are not real columns.
const NON_COLUMNS = ['global_products', 'products', '_pending']
export const toRow = (row) => {
  const out = { ...row }
  for (const k of NON_COLUMNS) delete out[k]
  return out
}

const check = ({ error }) => { if (error) throw error }

export function useDrawingHistory() {
  const undoStack = useRef([])
  const redoStack = useRef([])
  const busy = useRef(false)
  const [state, setState] = useState({ canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', busy: false, error: null })

  const sync = useCallback((extra = {}) => {
    const u = undoStack.current, r = redoStack.current
    setState(s => ({
      ...s,
      canUndo: u.length > 0, canRedo: r.length > 0,
      undoLabel: u[u.length - 1]?.label || '', redoLabel: r[r.length - 1]?.label || '',
      busy: busy.current,
      ...extra,
    }))
  }, [])

  const record = useCallback((entry) => {
    undoStack.current = [...undoStack.current, entry].slice(-MAX_STEPS)
    redoStack.current = []
    sync({ error: null })
  }, [sync])

  const clear = useCallback(() => {
    undoStack.current = []
    redoStack.current = []
    sync({ error: null })
  }, [sync])

  const run = useCallback(async (from, to, method) => {
    if (busy.current) return null
    const entry = from.current[from.current.length - 1]
    if (!entry) return null
    busy.current = true
    sync()
    try {
      await entry[method]()
      from.current = from.current.slice(0, -1)
      to.current = [...to.current, entry]
      busy.current = false
      sync({ error: null })
      return entry
    } catch (err) {
      console.error(`Designer ${method} failed:`, err)
      // The canvas may no longer match this step (someone else changed it) — drop history.
      undoStack.current = []
      redoStack.current = []
      busy.current = false
      sync({ error: `Couldn't ${method} "${entry.label}". The drawing may have changed — refresh to see the latest.` })
      return null
    }
  }, [sync])

  const undo = useCallback(() => run(undoStack, redoStack, 'undo'), [run])
  const redo = useCallback(() => run(redoStack, undoStack, 'redo'), [run])
  const dismissError = useCallback(() => sync({ error: null }), [sync])

  return { ...state, record, clear, undo, redo, dismissError }
}

// ── Placements (devices) ─────────────────────────────────────────────────────
// Deleting a device also removes / unlinks things that point at it, so we
// snapshot those before the delete and put them back on restore.

export async function snapshotPlacementLinks(ids) {
  if (!ids.length) return { components: [], cables: [], switchRefs: [] }
  const list = ids.join(',')
  const [comps, cables, refs] = await Promise.all([
    supabase.from('placement_components').select('*').in('placement_id', ids),
    supabase.from('cable_runs').select('*').or(`from_placement_id.in.(${list}),to_placement_id.in.(${list})`),
    supabase.from('drawing_placements').select('id, switch_placement_id').in('switch_placement_id', ids),
  ])
  check(comps); check(cables); check(refs)
  return { components: comps.data || [], cables: cables.data || [], switchRefs: refs.data || [] }
}

// Put deleted devices back with their original ids, then reconnect what pointed at them.
export async function restorePlacements(rows, links, { setPlacements, setCableRuns, sheetId }) {
  const { data, error } = await supabase
    .from('drawing_placements')
    .insert(rows.map(toRow))
    .select(PLACEMENT_SELECT)
  if (error) throw error
  const restored = data || []
  const ids = new Set(restored.map(p => p.id))
  setPlacements(prev => [...prev.filter(p => !ids.has(p.id)), ...restored])

  if (links.components.length) {
    check(await supabase.from('placement_components').upsert(links.components.map(toRow), { onConflict: 'id' }))
  }
  if (links.cables.length) {
    check(await supabase.from('cable_runs').upsert(links.cables.map(toRow), { onConflict: 'id' }))
    const onSheet = links.cables.filter(c => c.drawing_sheet_id === sheetId)
    const cIds = new Set(onSheet.map(c => c.id))
    if (onSheet.length) setCableRuns(prev => [...prev.filter(c => !cIds.has(c.id)), ...onSheet])
  }
  for (const ref of links.switchRefs) {
    check(await supabase.from('drawing_placements').update({ switch_placement_id: ref.switch_placement_id }).eq('id', ref.id))
  }
  return restored
}

export async function removePlacementsForHistory(ids, { setPlacements }) {
  const links = await snapshotPlacementLinks(ids)
  check(await supabase.from('drawing_placements').delete().in('id', ids))
  const idSet = new Set(ids)
  setPlacements(prev => prev.filter(p => !idSet.has(p.id)))
  return links
}

// ── Simple rows (cable runs, pathways, annotations) ──────────────────────────

export async function insertRows(table, rows, setRows) {
  check(await supabase.from(table).insert(rows.map(toRow)))
  const ids = new Set(rows.map(r => r.id))
  setRows(prev => [...prev.filter(r => !ids.has(r.id)), ...rows])
}

export async function deleteRows(table, rows, setRows) {
  const ids = rows.map(r => r.id)
  check(await supabase.from(table).delete().in('id', ids))
  const idSet = new Set(ids)
  setRows(prev => prev.filter(r => !idSet.has(r.id)))
}

export async function applyChanges(table, id, changes, setRows) {
  check(await supabase.from(table).update(changes).eq('id', id))
  setRows(prev => prev.map(r => r.id === id ? { ...r, ...changes } : r))
}
