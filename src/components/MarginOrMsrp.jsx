import { useProfile } from '../context/ProfileContext'

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`

/**
 * The small figure shown beside a proposal's value in lists: margin % for integrators,
 * MSRP (list value) for manufacturers — their main number is already the net dealer price.
 */
export default function MarginOrMsrp({ proposal, className = 'text-[#C8622A] text-sm font-semibold', msrpClassName = 'text-fp-muted text-xs tabular-nums' }) {
  const { profile } = useProfile()
  // Manufacturers quote off MSRP at a partner tier, so they have no cost/margin
  const isMfr = profile?.organizations?.org_type === 'manufacturer'
  if (isMfr) {
    return Number(proposal?.msrp_total) > 0
      ? <span className={msrpClassName} title="List value at MSRP">MSRP {money(proposal.msrp_total)}</span>
      : null
  }
  return proposal?.total_gross_margin_percent
    ? <span className={className}>{Number(proposal.total_gross_margin_percent).toFixed(1)}%</span>
    : null
}
