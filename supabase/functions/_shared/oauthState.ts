// Signed OAuth `state` so a callback only trusts org/user IDs that one of our own
// start functions issued for a signed-in user. Without the signature anyone could
// craft a state naming another org and link their own Stripe/QuickBooks/etc. to it.
import { validateUser } from './auth.ts'

const enc = new TextEncoder()
const MAX_AGE_MS = 10 * 60 * 1000

async function hmacKey() {
  const secret = Deno.env.get('OAUTH_STATE_SECRET') ?? ''
  if (secret.length < 16) throw new Error('OAUTH_STATE_SECRET is not set')
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g) ?? [], x => parseInt(x, 16))

/** State for `provider`, carrying `data` (org_id, user_id…), valid for 10 minutes. */
export async function signState(provider: string, data: Record<string, string>): Promise<string> {
  const payload = b64url(JSON.stringify({ ...data, p: provider, ts: Date.now() }))
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(payload))
  return `${payload}.${toHex(sig)}`
}

/** The data from a state we signed for `provider`, or null if forged, for another provider, or expired. */
export async function verifyState(provider: string, state: string | null): Promise<Record<string, string> | null> {
  try {
    const [payload, sig] = (state ?? '').split('.')
    if (!payload || !sig || !/^[0-9a-f]{64}$/.test(sig)) return null
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(), fromHex(sig), enc.encode(payload))
    if (!ok) return null
    const data = JSON.parse(fromB64url(payload))
    if (data.p !== provider || typeof data.ts !== 'number' || Date.now() - data.ts > MAX_AGE_MS) return null
    return data
  } catch {
    return null
  }
}

/** The signed-in user starting a connection; company-wide connections need an admin. */
export async function oauthStarter(req: Request, adminOnly: boolean) {
  const { profile, error } = await validateUser(req)
  if (error || !profile) return { profile: null, status: 401, error: 'Please sign in again.' }
  if (adminOnly && !(profile.role === 'admin' || profile.org_role === 'admin')) {
    return { profile: null, status: 403, error: 'Only an admin can connect this.' }
  }
  return { profile, status: 200, error: null }
}
