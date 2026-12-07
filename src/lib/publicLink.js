// Calls for logged-out visitors (e-sign, RFQ, shared drawing review). The server checks the
// link's token on every call; visitors never read the database directly.
const URL = 'https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/public-link'

/** Returns { ok, status, data }. Never throws. */
export async function publicLink(action, token, extra = {}) {
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token, ...extra }),
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: { error: 'Could not reach the server. Check your connection and try again.' } }
  }
}
