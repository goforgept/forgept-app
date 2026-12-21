// Stored links can come from imports or the API, so only ever link to http(s).
// "linkedin.com/in/x" gets https:// added; anything with another scheme (javascript:, data:) gets no link.
export function safeWebHref(value) {
  const v = (value || '').trim()
  if (!v) return null
  if (/^https?:\/\//i.test(v)) return v
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null
  return `https://${v}`
}
