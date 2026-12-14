// Self-service account deletion (App Store guideline 5.1.1(v)).
//
// Team member  → personal info is scrubbed, keys/push tokens removed, login deleted.
//                Records they created (proposals, tickets…) stay with the company.
// Last admin   → must make someone else an admin, or delete the whole company.
// Only person  → deleting the account deletes the company (typed company name required).
import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { validateUser, corsHeaders } from "../_shared/auth.ts"
import { deleteOrgData } from "../_shared/deleteOrg.ts"
import { sendEmail } from "../_shared/email.ts"

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const isAdminProfile = (p: any) => p?.org_role === 'admin' || p?.role === 'admin' || p?.org_roles?.is_admin === true

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const { user, profile, error: authError } = await validateUser(req)
  if (authError || !user || !profile) return json({ error: 'Please sign in again, then retry.' }, 401)

  const body = await req.json().catch(() => ({})) as { deleteCompany?: boolean, confirmName?: string }
  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

  // Never let a ForgePt super admin delete themselves (or our own company) from here.
  if (profile.is_superadmin || profile.role === 'superadmin') {
    return json({ error: 'Super admin accounts can’t be deleted from the app.' }, 403)
  }

  const [{ data: org }, { data: members }] = await Promise.all([
    admin.from('organizations').select('id, name').eq('id', profile.org_id).single(),
    admin.from('profiles').select('id, role, org_role, is_superadmin, deactivated_at, org_roles(is_admin)').eq('org_id', profile.org_id),
  ])
  if (!org) return json({ error: 'Could not find your company. Contact hello@goforgept.com.' }, 404)

  const others      = (members || []).filter((m: any) => m.id !== user.id && !m.deactivated_at)
  const otherAdmins = others.filter(isAdminProfile)
  const callerAdmin = isAdminProfile(profile)

  const notify = (what: string) => sendEmail({
    to: 'goforgept@gmail.com',
    subject: `Account deleted: ${what}`,
    html: `<p>${what}</p><p>User: ${user.email}<br/>Company: ${org.name} (${org.id})<br/>When: ${new Date().toISOString()}</p>`,
  }).catch(e => console.error('notify failed', e))

  // ── Delete the whole company ───────────────────────────────────────────────
  if (body.deleteCompany) {
    if (!callerAdmin) return json({ error: 'Only an admin can delete the company.' }, 403)
    if ((members || []).some((m: any) => m.is_superadmin || m.role === 'superadmin')) {
      return json({ error: 'This company can’t be deleted from the app. Contact hello@goforgept.com.' }, 403)
    }
    const typed = (body.confirmName || '').trim().toLowerCase()
    if (!typed || typed !== (org.name || '').trim().toLowerCase()) {
      return json({ error: 'Type your company name exactly to confirm.', code: 'confirm_name' }, 400)
    }

    const { profileIds, orgError } = await deleteOrgData(admin, org.id)
    const logins = Array.from(new Set([...profileIds, user.id]))
    const results = await Promise.allSettled(logins.map(id => admin.auth.admin.deleteUser(id).then(r => { if (r.error) throw r.error })))
    const loginFails = results.filter(r => r.status === 'rejected').length
    // A login that can't be deleted is locked and stripped of its email instead.
    await Promise.all(logins.map((id, i) => results[i].status === 'rejected'
      ? admin.auth.admin.updateUserById(id, { email: `deleted+${id}@deleted.goforgept.com`, ban_duration: '876000h', user_metadata: {} })
      : null))

    await notify(`Company "${org.name}" deleted by its admin${orgError || loginFails ? ` — NEEDS CLEANUP (org: ${orgError || 'ok'}, logins failed: ${loginFails})` : ''}`)
    return json({ ok: true, deleted: 'company' })
  }

  // ── Delete just this person ───────────────────────────────────────────────
  if (!others.length) {
    return json({ error: 'You’re the only person on this account, so deleting it deletes the company and all its data.', code: 'sole_member', companyName: org.name }, 409)
  }
  if (callerAdmin && !otherAdmins.length) {
    return json({ error: 'You’re the only admin. Make a teammate an admin first (Team page), or delete the whole company.', code: 'last_admin', companyName: org.name }, 409)
  }

  const scrubbedEmail = `deleted+${user.id}@deleted.goforgept.com`
  const { error: scrubErr } = await admin.from('profiles')
    .update({ full_name: 'Deleted user', email: scrubbedEmail, deactivated_at: new Date().toISOString() })
    .eq('id', user.id)
  if (scrubErr) console.error('profile scrub failed:', scrubErr.message)

  await Promise.all([
    admin.from('api_keys').delete().eq('user_id', user.id),
    admin.from('push_tokens').delete().eq('user_id', user.id),
    admin.from('notifications').delete().eq('user_id', user.id),
  ])

  const { error: delErr } = await admin.auth.admin.deleteUser(user.id)
  if (delErr) {
    // Records they created still point at them — lock the login and remove the email instead.
    const { error: banErr } = await admin.auth.admin.updateUserById(user.id, { email: scrubbedEmail, ban_duration: '876000h', user_metadata: {} })
    if (banErr) {
      await notify(`FAILED to delete ${user.email} — ${delErr.message} / ${banErr.message}`)
      return json({ error: 'We couldn’t finish deleting your account. Our team has been notified and will complete it within 2 business days.' }, 500)
    }
  }

  await notify(`Team member ${user.email} deleted their account`)
  return json({ ok: true, deleted: 'user' })
})
