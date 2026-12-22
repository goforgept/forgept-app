import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { sendEmail } from "../_shared/email.ts"
import { checkSuperadmin } from "../_shared/superadmin.ts"

// Approve an access request: create the login, the organization and the admin profile, then email
// the person their temporary password. Each step is checked; if a later step fails, what this call
// created is removed again so the request can simply be approved again.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  let step = 'reading the request'
  try {
    const body = await req.json().catch(() => ({}))
    const { requestId, sa_password } = body
    const fullName = String(body.fullName ?? '').trim()
    const email = String(body.email ?? '').trim().toLowerCase()
    const companyName = String(body.companyName ?? '').trim()

    // Super admin only: the console password AND a logged-in super admin account
    const sa = await checkSuperadmin(req, sa_password)
    if (!sa.ok) return json({ error: sa.status === 403
      ? 'Only a super admin account can approve requests.'
      : 'Super admin password not accepted. Lock and unlock the console, then try again.' }, sa.status)
    if (!requestId || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'This request has no valid email address.' }, 400)
    if (!companyName) return json({ error: 'This request has no company name.' }, 400)

    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

    // Already a ForgePt user? Don't create a second account or org.
    step = 'checking for an existing account'
    const { data: existingProfile } = await admin.from('profiles').select('id, org_id, organizations(name)').ilike('email', email.replace(/[\\%_]/g, c => '\\' + c)).limit(1).maybeSingle()
    if (existingProfile) {
      const orgName = (existingProfile as any).organizations?.name
      return json({ error: `${email} already has a ForgePt login${orgName ? ` (in "${orgName}")` : ''}. Add them from that org's team settings instead, or reject this request.` }, 409)
    }

    const tempPassword = crypto.randomUUID().replace(/-/g, '').slice(0, 16) + 'A1!'

    // 1. Login. A login with no profile is left over from an earlier failed approval: reuse it.
    step = 'creating the login'
    let userId: string
    let createdUser = false
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email, password: tempPassword, email_confirm: true, user_metadata: { full_name: fullName },
    })
    if (created?.user) { userId = created.user.id; createdUser = true }
    else {
      const exists = createErr && (createErr as any).code === 'email_exists' || /already (been )?registered|already exists/i.test(createErr?.message ?? '')
      if (!exists) throw new Error(createErr?.message || 'the login could not be created')
      let found: string | null = null
      for (let page = 1; page <= 20 && !found; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw new Error(error.message)
        found = data.users.find(u => (u.email ?? '').toLowerCase() === email)?.id ?? null
        if (data.users.length < 1000) break
      }
      if (!found) throw new Error('a login with this email exists but could not be found')
      userId = found
      const { error: pwErr } = await admin.auth.admin.updateUserById(userId, { password: tempPassword, email_confirm: true, user_metadata: { full_name: fullName } })
      if (pwErr) throw new Error(pwErr.message)
    }

    // 2. Organization
    step = 'creating the organization'
    const { data: org, error: orgErr } = await admin.from('organizations').insert({ name: companyName, status: 'active' }).select('id').single()
    if (orgErr || !org) {
      if (createdUser) await admin.auth.admin.deleteUser(userId)
      throw new Error(orgErr?.message || 'no organization returned')
    }

    // 3. Admin profile
    step = 'creating the profile'
    const { error: profErr } = await admin.from('profiles').insert({
      id: userId, email, full_name: fullName, company_name: companyName, org_id: org.id, org_role: 'admin', role: 'admin',
    })
    if (profErr) {
      await admin.from('organizations').delete().eq('id', org.id)
      if (createdUser) await admin.auth.admin.deleteUser(userId)
      throw new Error(profErr.message)
    }

    // 4. Mark the request approved
    step = 'marking the request approved'
    const { error: reqErr } = await admin.from('access_requests').update({ status: 'approved' }).eq('id', requestId)
    if (reqErr) console.error('approve-request: account created but request not marked approved:', reqErr.message)

    // 5. Welcome email. The account exists either way, so a failed email doesn't undo it.
    step = 'sending the welcome email'
    let emailSent = true
    try {
      await sendEmail({
        to: email,
        subject: 'Your ForgePt. account is ready!',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #0F1C2E;">Welcome to ForgePt.</h2>
            <p>Hi ${esc(fullName || 'there')},</p>
            <p>Your account has been approved and is ready to use!</p>
            <p>Here are your login details:</p>
            <p><strong>Email:</strong> ${esc(email)}</p>
            <p><strong>Temporary Password:</strong> ${tempPassword}</p>
            <p>Please log in and change your password in Settings right away.</p>
            <br/>
            <a href="https://app.goforgept.com" style="background: #C8622A; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">
              Log In to ForgePt.
            </a>
            <br/><br/>
            <p>If you have any questions just reply to this email.</p>
            <p>— The ForgePt. Team</p>
          </div>
        `,
        fromName: 'ForgePt.',
      })
    } catch (e) {
      emailSent = false
      console.error('approve-request: welcome email failed:', (e as Error)?.message)
    }

    return json({ success: true, emailSent, orgId: org.id })
  } catch (err: any) {
    console.error(`approve-request failed while ${step}:`, err?.message)
    return json({ error: `Failed while ${step}: ${err?.message ?? 'unknown error'}` }, 500)
  }
})
