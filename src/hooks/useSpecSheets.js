import { useEffect, useRef, useState } from 'react'
import { fetchSpecSheetMap } from '../lib/specSheet'

const key = (p) => String(p ?? '').trim().toLowerCase()

// Looks up spec sheet links for the given part numbers (Product Library + Catalog).
// Only new part numbers are fetched, after a short pause so typing doesn't spam requests.
export function useSpecSheets(orgId, partNumbers) {
  const [links, setLinks] = useState(() => new Map())
  const checked = useRef(new Set())
  const wanted = [...new Set((partNumbers || []).map(p => String(p ?? '').trim()).filter(Boolean))]
  const pending = wanted.filter(p => !checked.current.has(key(p)))
  const pendingKey = pending.map(key).sort().join('|')

  useEffect(() => {
    if (!orgId || !pendingKey) return
    const parts = pending
    const t = setTimeout(async () => {
      parts.forEach(p => checked.current.add(key(p)))
      const found = await fetchSpecSheetMap(orgId, parts)
      if (found.size) setLinks(prev => new Map([...prev, ...found]))
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, pendingKey])

  return (partNumber) => links.get(key(partNumber)) || null
}
