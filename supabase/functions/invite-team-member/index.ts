import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { validateUser, corsHeaders } from "../_shared/auth.ts"
import { sendEmail } from "../_shared/email.ts"

// Temporary invite password from a cryptographically secure source (no ambiguous characters).
// Rejection sampling avoids bias toward the first characters of the alphabet.
const PW_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
function makeTempPassword(length = 14): string {
  const limit = 256 - (256 % PW_CHARS.length)
  let out = ''
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out += PW_CHARS[b % PW_CHARS.length]
    }
  }
  return out + 'A1!'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const { user, profile, error } = await validateUser(req)
  if (error) {
    return new Response(JSON.stringify({ error }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }

  if (profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }

  const fail = (error: string, status = 400) =>
    new Response(JSON.stringify({ error }), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  try {
    const body = await req.json()
    const { orgId } = body
    const email = String(body.email ?? '').trim().toLowerCase()
    const fullNameRaw = String(body.fullName ?? '').trim().slice(0, 120)
    // Only the two roles the invite form offers; never 'superadmin' or anything else
    const orgRole = body.orgRole === 'admin' ? 'admin' : 'rep'

    if (orgId !== profile.org_id) return fail('Forbidden', 403)
    if (!fullNameRaw || !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email) || email.length > 254) {
      return fail('Enter a valid name and email.')
    }
    const fullNameHtml = fullNameRaw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const adminSupabase = createClient(supabaseUrl, serviceKey)
    const adminHeaders = { 'Content-Type': 'application/json', 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}` }

    // Existing account with this email? Look it up by exact email (profiles), then confirm against the auth record.
    // Never touch someone who belongs to another company or has already used their account.
    const { data: existingProfile } = await adminSupabase.from('profiles')
      .select('id, org_id').ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`)).maybeSingle()
    if (existingProfile) {
      if (existingProfile.org_id && existingProfile.org_id !== profile.org_id) {
        return fail('This email already has a ForgePt account with another company. Ask them to use a different email, or contact ForgePt support.', 409)
      }
      const userRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingProfile.id}`, { headers: adminHeaders })
      const existingUser = userRes.ok ? await userRes.json() : null
      if (!existingUser?.id || String(existingUser.email || '').toLowerCase() !== email) {
        return fail('Could not check this email. Contact ForgePt support.', 409)
      }
      if (existingUser.last_sign_in_at) {
        return fail(existingProfile.org_id === profile.org_id
          ? 'This person is already on your team. They can use "Forgot password" on the login page if they need to reset it.'
          : 'This email already has a ForgePt account. Contact ForgePt support to add it to your team.', 409)
      }
    }

    const tempPassword = makeTempPassword()

    // Step 1: create auth user
    const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: fullNameRaw },
        app_metadata: { must_change_password: true }
      })
    })

    const authData = await authRes.json()
    let userId = authData.id

    if (!userId) {
      // Auth user already exists. Only a re-send is allowed: someone already invited to this team (or with no
      // company) who has never logged in — checked above. Anything else is refused rather than guessed at.
      if (!existingProfile) {
        return fail('This email already has a ForgePt login. Contact ForgePt support to add it to your team.', 409)
      }
      userId = existingProfile.id

      // Reset the password so the new temp password in the email actually works
      const pwRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ password: tempPassword })
      })
      if (!pwRes.ok) {
        const txt = await pwRes.text()
        throw new Error(`Password reset failed: ${txt}`)
      }
    }

    // Step 2: stamp org_id on the profile (update existing or insert if trigger didn't create it)
    const { data: org } = await adminSupabase
      .from('organizations')
      .select('name')
      .eq('id', profile.org_id)
      .single()

    const profilePayload = {
      id: userId,
      email,
      full_name: fullNameRaw,
      org_id: profile.org_id,
      org_role: orgRole,
      role: orgRole,
      company_name: org?.name ?? null,
    }

    const { error: upsertError } = await adminSupabase
      .from('profiles')
      .upsert(profilePayload, { onConflict: 'id' })

    if (upsertError) throw new Error(`Profile upsert failed: ${upsertError.message}`)

    // Step 3: verify
    const { data: verifyProfile } = await adminSupabase
      .from('profiles')
      .select('id, org_id')
      .eq('id', userId)
      .single()

    if (!verifyProfile?.org_id) {
      throw new Error('org_id failed to stamp on profile — check DB triggers or constraints')
    }

    // Step 4: send invite email via Google Workspace SMTP
    await sendEmail({
      to: email,
      subject: "You've been invited to ForgePt.",
      replyTo: user?.email || undefined,   // the admin who sent the invite
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #0F1C2E;">You're invited to ForgePt.</h2>
          <p>Hi ${fullNameHtml},</p>
          <p>You've been added to your team's ForgePt. account. Here are your login details:</p>
          <p><strong>Email:</strong> ${email}</p>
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
      `
    })

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message ?? 'Unknown error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
