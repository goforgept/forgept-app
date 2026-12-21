import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { deleteOrgData } from "../_shared/deleteOrg.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const body = await req.json()
    const { orgId, userId } = body

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceKey  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const anonKey     = Deno.env.get('SUPABASE_ANON_KEY') ?? ''

    // Verify caller is a superadmin using their own token — required for BOTH paths below
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: authError } = await userClient.auth.getUser()
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const { data: callerProfile } = await userClient.from('profiles').select('role, is_superadmin').eq('id', user.id).single()
    if (callerProfile?.role !== 'superadmin' && callerProfile?.is_superadmin !== true) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const admin = createClient(supabaseUrl, serviceKey)
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    // A login that can't be deleted (something still points at it) is locked and stripped of its email instead
    const removeLogin = async (uid: string): Promise<string | null> => {
      const { error } = await admin.auth.admin.deleteUser(uid)
      if (!error) return null
      console.error(`auth delete failed for ${uid}:`, error.message)
      await admin.auth.admin.updateUserById(uid, { email: `deleted+${uid}@deleted.goforgept.com`, ban_duration: '876000h', user_metadata: {} })
      return error.message
    }

    // ── Single user delete ───────────────────────────────────────────────────
    if (userId && !orgId) {
      const { data: target } = await admin.from('profiles').select('id, is_superadmin, role').eq('id', userId).maybeSingle()
      if (target?.is_superadmin || target?.role === 'superadmin') return json({ error: "A superadmin can't be deleted here." }, 403)

      await Promise.all([
        admin.from('api_keys').delete().eq('user_id', userId),
        admin.from('push_tokens').delete().eq('user_id', userId),
        admin.from('notifications').delete().eq('user_id', userId),
        admin.from('team_members').delete().eq('profile_id', userId),
      ])
      // Records they created (proposals, logs…) may still point at the profile: then keep it, scrubbed and deactivated
      const { error: profErr } = await admin.from('profiles').delete().eq('id', userId)
      if (profErr) {
        console.error('profile delete failed, scrubbing instead:', profErr.message)
        await admin.from('profiles').update({ full_name: 'Deleted user', email: `deleted+${userId}@deleted.goforgept.com`, deactivated_at: new Date().toISOString() }).eq('id', userId)
      }
      const loginErr = await removeLogin(userId)
      return json({ success: true, ...(profErr || loginErr ? { note: 'Some of their records still reference this person, so the profile was deactivated and the login locked instead of fully deleted.' } : {}) })
    }

    if (!orgId) return json({ error: 'orgId or userId required' }, 400)

    // Never delete a company that contains a superadmin (e.g. ForgePt's own)
    const { data: members } = await admin.from('profiles').select('id, is_superadmin, role').eq('org_id', orgId)
    if ((members || []).some((m: any) => m.is_superadmin || m.role === 'superadmin')) {
      return json({ error: "This company has a superadmin in it, so it can't be deleted here." }, 403)
    }

    // Same delete as a customer deleting their own company (shared, kept up to date)
    const { profileIds, orgError } = await deleteOrgData(admin, orgId)
    const loginErrors = (await Promise.all(profileIds.map(removeLogin))).filter(Boolean)
    if (loginErrors.length) console.error(`${loginErrors.length}/${profileIds.length} logins locked instead of deleted`)

    if (orgError) {
      console.error('org delete failed:', orgError)
      return json({ error: `The company's data was removed, but the company record itself couldn't be deleted: ${orgError}` }, 500)
    }
    return json({ success: true })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
