// Contact phone fields: main number (phone + phone_label) plus extra numbers (extra_phones jsonb).
import { PHONE_LABELS, TEL_OK } from '../../lib/phones'
const typeClass = 'w-24 shrink-0 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2 py-2 text-sm focus:outline-none focus:border-fp-brand'
const numClass = 'flex-1 min-w-0 bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand'

/** form needs phone, phone_label, extra_phones. showCall adds tel: links (existing contacts). */
export default function PhoneFields({ form, setForm, showCall = false }) {
  const extras = form.extra_phones || []
  const setExtra = (i, patch) => setForm(p => ({ ...p, extra_phones: (p.extra_phones || []).map((x, j) => j === i ? { ...x, ...patch } : x) }))
  return (
    <div>
      <label className="text-fp-muted text-xs mb-1 block">Phone</label>
      <div className="flex gap-2">
        <select value={form.phone_label || ''} aria-label="Main number type"
          onChange={e => setForm(p => ({ ...p, phone_label: e.target.value }))} className={typeClass}>
          <option value="">Type</option>
          {PHONE_LABELS.map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <input type="text" value={form.phone || ''} placeholder="(615) 555-0100" aria-label="Main number"
          onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} className={numClass} />
        <span className="w-8 shrink-0" aria-hidden="true" />
      </div>
      {showCall && form.phone && TEL_OK.test(form.phone) && (
        <a href={`tel:${form.phone}`} className="text-[#C8622A] text-xs mt-1 inline-block hover:underline">
          {form.phone_label ? `Call ${form.phone_label.toLowerCase()} →` : 'Call →'}
        </a>
      )}
      {extras.map((ph, i) => (
        <div key={i} className="mt-2">
          <div className="flex gap-2">
            <select value={ph.label} aria-label="Number type" onChange={e => setExtra(i, { label: e.target.value })} className={typeClass}>
              {PHONE_LABELS.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <input type="text" value={ph.number} placeholder="(615) 555-0100" aria-label={`${ph.label} number`}
              onChange={e => setExtra(i, { number: e.target.value })} className={numClass} />
            <button type="button" title="Remove number"
              onClick={() => setForm(p => ({ ...p, extra_phones: (p.extra_phones || []).filter((_, j) => j !== i) }))}
              className="w-8 shrink-0 text-fp-muted hover:text-red-400 text-lg leading-none">×</button>
          </div>
          {showCall && ph.number && TEL_OK.test(ph.number.trim()) && (
            <a href={`tel:${ph.number.trim()}`} className="text-[#C8622A] text-xs mt-1 inline-block hover:underline">Call {ph.label.toLowerCase()} →</a>
          )}
        </div>
      ))}
      {extras.length < 10 && (
        <button type="button"
          onClick={() => setForm(p => ({ ...p, extra_phones: [...(p.extra_phones || []), { label: 'Mobile', number: '' }] }))}
          className="text-[#C8622A] text-xs mt-2 hover:underline">+ Add another number</button>
      )}
    </div>
  )
}
