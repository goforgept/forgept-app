// Contact phone helpers: client_contacts.phone_label + extra_phones [{ label, number }].
export const PHONE_LABELS = ['Mobile', 'Office', 'Home', 'Fax', 'Other']
export const TEL_OK = /^[0-9+\-().#, ]{7,20}$/

/** Extra numbers as saved: [{ label, number }], blanks dropped, max 10. */
export const cleanExtraPhones = (list) => (Array.isArray(list) ? list : [])
  .map(p => ({ label: PHONE_LABELS.includes(p?.label) ? p.label : 'Other', number: String(p?.number || '').trim().slice(0, 40) }))
  .filter(p => p.number)
  .slice(0, 10)

/** Main number type as saved (null when unset). */
export const cleanPhoneLabel = (label) => (PHONE_LABELS.includes(label) ? label : null)
