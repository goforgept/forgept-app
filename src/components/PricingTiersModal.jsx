import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { fetchTiers } from '../lib/pricingTiers'

// Manufacturer partner tiers: a discount off MSRP per tier, optionally different per catalog category.
export default function PricingTiersModal({ orgId, isAdmin, categories = [], onClose }) {
  const [tiers, setTiers] = useState([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState(null)
  const [error, setError] = useState(null)

  const load = () => fetchTiers(orgId).then(rows => {
    setTiers(rows.map(t => ({ ...t, category_discounts: t.category_discounts || {} })))
    setLoading(false)
  })
  useEffect(() => {
    if (!orgId) return
    fetchTiers(orgId).then(rows => {
      setTiers(rows.map(t => ({ ...t, category_discounts: t.category_discounts || {} })))
      setLoading(false)
    })
  }, [orgId])

  const update = (idx, patch) => setTiers(prev => prev.map((t, i) => i === idx ? { ...t, ...patch, _dirty: true } : t))
  const setCat = (idx, cat, val) => setTiers(prev => prev.map((t, i) => {
    if (i !== idx) return t
    const next = { ...t.category_discounts }
    if (val === '') delete next[cat]; else next[cat] = val
    return { ...t, category_discounts: next, _dirty: true }
  }))

  const addTier = () => setTiers(prev => [...prev, { _new: true, _dirty: true, name: '', default_discount_percent: '', category_discounts: {}, sort_order: prev.length }])

  const save = async (idx) => {
    const t = tiers[idx]
    if (!t.name.trim()) { setError('Give the tier a name.'); return }
    const pct = parseFloat(t.default_discount_percent)
    if (!(pct >= 0 && pct <= 100)) { setError('Discount must be between 0 and 100%.'); return }
    const cats = {}
    for (const [k, v] of Object.entries(t.category_discounts || {})) {
      const n = parseFloat(v)
      if (!(n >= 0 && n <= 100)) { setError(`${k}: discount must be between 0 and 100%.`); return }
      cats[k] = n
    }
    setError(null); setSavingId(idx)
    const row = { org_id: orgId, name: t.name.trim(), default_discount_percent: pct, category_discounts: cats, sort_order: t.sort_order ?? idx }
    const { error: err } = t._new
      ? await supabase.from('pricing_tiers').insert(row)
      : await supabase.from('pricing_tiers').update(row).eq('id', t.id)
    setSavingId(null)
    if (err) { setError(err.message); return }
    load()
  }

  const remove = async (idx) => {
    const t = tiers[idx]
    if (t._new) { setTiers(prev => prev.filter((_, i) => i !== idx)); return }
    const { count } = await supabase.from('clients').select('id', { count: 'exact', head: true }).eq('pricing_tier_id', t.id)
    if (!window.confirm(`Delete the ${t.name} tier?${count ? ` ${count} partner${count === 1 ? '' : 's'} will be left with no tier (MSRP pricing).` : ''}`)) return
    const { error: err } = await supabase.from('pricing_tiers').delete().eq('id', t.id)
    if (err) { setError(err.message); return }
    load()
  }

  const input = 'bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand disabled:opacity-60'

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[70] p-4" onClick={onClose}>
      <div className="bg-fp-card rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start px-6 py-4 border-b border-fp-border gap-4">
          <div>
            <h3 className="text-fp-text font-bold text-lg">Partner Tiers</h3>
            <p className="text-fp-muted text-xs mt-0.5">Each tier is a discount off MSRP. Set a different discount for a category (e.g. Software) if it isn't the same as the tier's default. Products marked "MSRP only" are never discounted.</p>
          </div>
          <button onClick={onClose} className="text-fp-muted hover:text-fp-text p-1" aria-label="Close">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {error && <p className="text-red-400 text-sm">{error}</p>}
          {loading ? <p className="text-fp-muted text-sm">Loading…</p> : tiers.length === 0 && (
            <p className="text-fp-muted text-sm">No tiers yet. Add one for each partner level, for example Distributor 45%, Dealer 35%.</p>
          )}
          {tiers.map((t, idx) => (
            <div key={t.id || `new-${idx}`} className="bg-fp-inset rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="flex-1 min-w-[160px]">
                  <label className="text-fp-muted text-xs mb-1 block" htmlFor={`tier-name-${idx}`}>Tier name</label>
                  <input id={`tier-name-${idx}`} className={`${input} w-full`} value={t.name} disabled={!isAdmin} placeholder="e.g. Gold Dealer"
                    onChange={e => update(idx, { name: e.target.value })} />
                </div>
                <div className="w-36">
                  <label className="text-fp-muted text-xs mb-1 block" htmlFor={`tier-pct-${idx}`}>% off MSRP</label>
                  <input id={`tier-pct-${idx}`} type="number" min="0" max="100" step="0.5" className={`${input} w-full`} value={t.default_discount_percent} disabled={!isAdmin}
                    onChange={e => update(idx, { default_discount_percent: e.target.value })} />
                </div>
              </div>
              {categories.length > 0 && (
                <div>
                  <p className="text-fp-muted text-xs mb-2">By category <span className="opacity-70">(blank = use the tier's {t.default_discount_percent || 0}%)</span></p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {categories.map(cat => (
                      <label key={cat} className="flex items-center gap-2 bg-fp-card rounded-lg px-2 py-1.5">
                        <span className="text-fp-text text-xs flex-1 truncate" title={cat}>{cat}</span>
                        <input type="number" min="0" max="100" step="0.5" disabled={!isAdmin} aria-label={`${cat} discount`}
                          value={t.category_discounts?.[cat] ?? ''} placeholder="—"
                          onChange={e => setCat(idx, cat, e.target.value)}
                          className="w-16 bg-fp-inset text-fp-text border border-fp-border rounded px-2 py-1 text-xs text-right focus:outline-none focus:border-fp-brand" />
                        <span className="text-fp-muted text-xs">%</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {isAdmin && (
                <div className="flex gap-3 justify-end">
                  <button onClick={() => remove(idx)} className="text-fp-muted hover:text-red-400 text-xs">Delete</button>
                  {t._dirty && (
                    <button onClick={() => save(idx)} disabled={savingId === idx}
                      className="bg-fp-brand text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#b5571f] disabled:opacity-50">
                      {savingId === idx ? 'Saving…' : 'Save tier'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="px-6 py-3 border-t border-fp-border flex justify-between items-center gap-3">
          <p className="text-fp-muted text-xs">Assign a tier on each partner's client page.</p>
          {isAdmin
            ? <button onClick={addTier} className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f]">+ Add tier</button>
            : <p className="text-fp-muted text-xs">Only admins can change tiers.</p>}
        </div>
      </div>
    </div>
  )
}
