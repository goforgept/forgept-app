// Spec sheet link field: live safety check, shows the destination domain and a test link (same rules as Catalog).
import { parseSpecUrl, specDomain, specLinkError } from '../lib/specSheet'

export default function SpecLinkInput({ id, value, onChange, className = '' }) {
  const err = specLinkError(value)
  const href = !err && String(value || '').trim() ? parseSpecUrl(value).url : null
  return (
    <div>
      <input id={id} type="url" inputMode="url" value={value || ''} placeholder="https://… spec sheet link (optional)"
        onChange={e => onChange(e.target.value)}
        className={`w-full bg-fp-inset text-fp-text border rounded-lg px-3 py-2 text-sm focus:outline-none ${err ? 'border-red-400' : 'border-fp-border focus:border-fp-brand'} placeholder-[#8A9AB0] ${className}`} />
      {err ? <p className="text-red-400 text-xs mt-1">{err}</p>
        : href ? <p className="text-fp-muted text-xs mt-1">Goes to <span className="text-fp-text">{specDomain(href)}</span> · <a href={href} target="_blank" rel="noopener noreferrer" className="text-fp-brand hover:underline">Test link ↗</a></p>
        : null}
    </div>
  )
}
