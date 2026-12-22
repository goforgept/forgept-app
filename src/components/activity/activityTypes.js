// Shared activity vocabulary: types, outcomes, icons and grouping helpers.
// Used by the composer (logging) and the timeline (reading).

// The four things a person logs. Colors are fixed per type so a call always looks like a call.
export const LOG_TYPES = [
  { value: 'note',    label: 'Note',    tone: 'text-slate-500 bg-slate-500/10',     placeholder: 'What should the team know?' },
  { value: 'call',    label: 'Call',    tone: 'text-emerald-600 bg-emerald-500/10', placeholder: 'What came out of the call?' },
  { value: 'email',   label: 'Email',   tone: 'text-sky-600 bg-sky-500/10',         placeholder: 'What did you send or hear back?' },
  { value: 'meeting', label: 'Meeting', tone: 'text-violet-600 bg-violet-500/10',   placeholder: 'What was decided? Any next steps?' },
]

export const OUTCOMES = {
  call: [
    { value: 'connected', label: 'Connected' },
    { value: 'voicemail', label: 'Left voicemail' },
    { value: 'no_answer', label: 'No answer' },
  ],
  meeting: [
    { value: 'held',    label: 'Held' },
    { value: 'no_show', label: 'No-show' },
  ],
}

export const outcomeLabel = (type, value) =>
  (OUTCOMES[type] || []).find(o => o.value === value)?.label || null

// Older and automatic entries use extra type names; fold them into the four families.
const EMAIL_FAMILY = ['email', 'followup_email', 'email_sent', 'ai_email', 'invoice_sent']
export const familyOf = (type) => {
  if (type === 'call') return 'call'
  if (type === 'meeting') return 'meeting'
  if (EMAIL_FAMILY.includes(type)) return 'email'
  return 'note'
}

export const typeMeta = (type) => LOG_TYPES.find(t => t.value === familyOf(type)) || LOG_TYPES[0]

export const isSystem = (a) => a.source === 'system'

// activities.created_at is stored without a time zone (UTC). Browsers read a bare
// timestamp as local time, so mark it as UTC before parsing.
export const toDate = (v) => {
  if (!v) return null
  if (v instanceof Date) return v
  const hasZone = /([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(v)
  return new Date(hasZone ? v : v.replace(' ', 'T') + 'Z')
}

// When it happened (falls back to when it was logged for older entries)
export const whenOf = (a) => toDate(a.occurred_at || a.created_at)

export const initials = (name) => {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export const timeOf = (date) =>
  new Date(date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

export const dayLabel = (date) => {
  const d = new Date(date)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const that = new Date(d); that.setHours(0, 0, 0, 0)
  const diff = Math.round((today - that) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff === -1) return 'Tomorrow'
  const sameYear = d.getFullYear() === today.getFullYear()
  return d.toLocaleDateString('en-US', { weekday: diff < 7 && diff > 0 ? 'long' : undefined, month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' })
}

// First line becomes the title; the rest (or the whole thing, if the first line is long) is the body.
export const splitText = (text) => {
  const trimmed = (text || '').trim()
  if (!trimmed) return { title: '', body: null }
  const [first, ...rest] = trimmed.split('\n')
  const firstLine = first.trim()
  if (firstLine.length <= 120) {
    const body = rest.join('\n').trim()
    return { title: firstLine, body: body || null }
  }
  return { title: firstLine.slice(0, 117).trimEnd() + '…', body: trimmed }
}

export const joinText = (title, body) => {
  if (!body) return title || ''
  // Long first line was truncated into the title: body already holds everything
  if (title?.endsWith('…') && body.startsWith(title.slice(0, -1))) return body
  return `${title}\n${body}`
}

// Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">
export const toLocalInput = (date) => {
  const d = new Date(date)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const ymd = (date) => {
  const d = new Date(date)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
