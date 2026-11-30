// Scheduled jobs (pg_cron → net.http_post) authenticate with our own CRON_SECRET, not a Supabase
// API key: legacy keys were disabled on 2026-09-01, and decoding a JWT without verifying its
// signature (what these functions used to do) let anyone forge a "service_role" token.

/** True when the request carries `Authorization: Bearer <CRON_SECRET>`. Constant-time compare. */
export function isCronRequest(req: Request): boolean {
  return hasBearerSecret(req, 'CRON_SECRET')
}

/** True when the request carries `Authorization: Bearer <value of env var secretName>`. */
export function hasBearerSecret(req: Request, secretName: string): boolean {
  const header = req.headers.get('Authorization') ?? ''
  return secretMatches(header.startsWith('Bearer ') ? header.slice(7) : '', secretName)
}

/** Constant-time check of `given` against env var `secretName` (refuses if unset or shorter than minLength). */
export function secretMatches(given: unknown, secretName: string, minLength = 16): boolean {
  const secret = Deno.env.get(secretName) ?? ''
  if (secret.length < Math.max(1, minLength)) {
    console.error(`${secretName} is missing or too short — refusing call`)
    return false
  }
  if (typeof given !== 'string') return false
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(secret)
  let diff = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]
  return diff === 0
}
