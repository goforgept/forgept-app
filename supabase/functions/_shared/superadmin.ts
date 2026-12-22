import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { secretMatches } from "./cron.ts"

// Super Admin console calls need BOTH:
//   1. the SA password (SA_PASSWORD), and
//   2. a logged-in user whose profile is a super admin.
// The password alone used to be enough, from any account.

export type SuperadminCheck =
  | { ok: true; userId: string }
  | { ok: false; status: number; error: string }

export async function checkSuperadmin(req: Request, saPassword: unknown): Promise<SuperadminCheck> {
  // "Invalid password" is what the console looks for to lock itself again — keep the wording.
  if (!secretMatches(saPassword, 'SA_PASSWORD', 1)) return { ok: false, status: 401, error: 'Invalid password' }

  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return { ok: false, status: 401, error: 'Unauthorized' }

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: { user }, error } = await userClient.auth.getUser()
  if (error || !user) return { ok: false, status: 401, error: 'Unauthorized' }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
  const { data: profile } = await admin.from('profiles').select('role, is_superadmin').eq('id', user.id).maybeSingle()
  if (!(profile?.is_superadmin === true || profile?.role === 'superadmin')) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }
  return { ok: true, userId: user.id }
}
