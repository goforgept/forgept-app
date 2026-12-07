import { useState } from 'react'

// Manufacturer proposals: which partner tier prices this quote, an optional registered deal
// (extra points off MSRP), and a reprice action. Warns when the partner's tier has changed since quoting.
// The parent keys this on the saved deal fields, so the inputs reset when those load or change.
export default function PartnerPricingBar({ tiers, pricing, clientTierId, activeTier, canEdit, hasItems, onSave, onReprice }) {
  const [regNumber, setRegNumber] = useState(pricing.deal_reg_number || '')
  const [regPoints, setRegPoints] = useState(pricing.deal_reg_points ?? '')

  const quotedTierId = pricing.pricing_tier_id || null
  const tierName = (tid) => tiers.find(t => t.id === tid)?.name || 'MSRP (no tier)'
  const tierChanged = hasItems && quotedTierId && clientTierId !== quotedTierId
  const points = parseFloat(pricing.deal_reg_points) || 0

  const savePoints = () => {
    const n = regPoints === '' ? '' : parseFloat(regPoints)
    if (n !== '' && !(n >= 0 && n <= 100)) { alert('Registered deal discount must be between 0 and 100 points.'); setRegPoints(pricing.deal_reg_points ?? ''); return }
    if (String(n) !== String(pricing.deal_reg_points ?? '')) onSave({ deal_reg_points: n })
  }

  const input = 'bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand disabled:opacity-60'

  return (
    <div className="bg-fp-card rounded-xl p-4 md:p-5 space-y-3">
      {tierChanged && (
        <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-3 py-2 flex flex-wrap items-center gap-3" role="status">
          <p className="text-yellow-400 text-sm flex-1 min-w-[200px]">
            Needs requoting: this partner is now <strong>{tierName(clientTierId)}</strong>, but this quote is priced at <strong>{tierName(quotedTierId)}</strong>.
          </p>
          {canEdit && (
            <button onClick={() => onReprice(clientTierId)} className="bg-yellow-500/20 text-yellow-300 hover:bg-yellow-500/30 px-3 py-1.5 rounded-lg text-xs font-semibold">
              Reprice at {tierName(clientTierId)}
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <label className="text-fp-muted text-xs mb-1 block" htmlFor="pp-tier">Partner tier</label>
          <select id="pp-tier" className={`${input} w-full`} disabled={!canEdit}
            value={quotedTierId || ''}
            onChange={e => onSave({ pricing_tier_id: e.target.value || null })}>
            <option value="">{clientTierId ? `Partner's tier (${tierName(clientTierId)})` : 'MSRP (no tier)'}</option>
            {tiers.map(t => <option key={t.id} value={t.id}>{t.name} — {t.default_discount_percent}% off</option>)}
          </select>
        </div>
        <div className="w-40">
          <label className="text-fp-muted text-xs mb-1 block" htmlFor="pp-reg">Deal registration #</label>
          <input id="pp-reg" className={`${input} w-full`} disabled={!canEdit} value={regNumber} placeholder="Optional"
            onChange={e => setRegNumber(e.target.value)}
            onBlur={() => { if (regNumber.trim() !== (pricing.deal_reg_number || '')) onSave({ deal_reg_number: regNumber }) }} />
        </div>
        <div className="w-32">
          <label className="text-fp-muted text-xs mb-1 block" htmlFor="pp-pts">Extra % off MSRP</label>
          <input id="pp-pts" type="number" min="0" max="100" step="0.5" className={`${input} w-full`} disabled={!canEdit} value={regPoints} placeholder="0"
            onChange={e => setRegPoints(e.target.value)} onBlur={savePoints} />
        </div>
        {canEdit && hasItems && (
          <button onClick={() => onReprice(quotedTierId || clientTierId)}
            className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f]">
            Reprice to tier
          </button>
        )}
      </div>
      <p className="text-fp-muted text-xs">
        Catalog items are priced at {activeTier ? `${activeTier.name} (${activeTier.default_discount_percent}% off MSRP, by category where set)` : 'MSRP'}
        {points ? ` plus ${points} extra points for the registered deal` : ''}. MSRP-only products are never discounted. Changing the tier or deal discount doesn't change items already on the quote until you reprice.
      </p>
    </div>
  )
}
