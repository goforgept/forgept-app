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
          {/* Drawn by us, not the OS: on some Windows machines the native box showed the value unreadably */}
          <div className="relative">
            <select id="pp-tier" className={`${input} w-full appearance-none pr-8`} disabled={!canEdit}
              style={{ color: 'var(--fp-text)', backgroundColor: 'var(--fp-inset)', WebkitTextFillColor: 'var(--fp-text)' }}
              value={quotedTierId || ''}
              onChange={e => onSave({ pricing_tier_id: e.target.value || null })}>
              <option value="">{clientTierId ? `Partner's tier (${tierName(clientTierId)})` : 'MSRP (no tier)'}</option>
              {tiers.map(t => <option key={t.id} value={t.id}>{t.name} — {t.default_discount_percent}% off</option>)}
            </select>
            <svg aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-fp-muted" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
            </svg>
          </div>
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
