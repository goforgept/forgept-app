import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { validateUser, corsHeaders } from "../_shared/auth.ts"

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const { profile, error } = await validateUser(req)
  if (error) {
    return new Response(JSON.stringify({ error }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }

  if (profile.org_role !== 'admin' && profile.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }

  try {
    const { userId, reactivate } = await req.json()
    if (!userId) throw new Error('userId required')
    if (userId === profile.id) throw new Error("You can't remove yourself.")

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const adminSupabase = createClient(supabaseUrl, serviceKey)

    // Confirm the target belongs to the same org and is not an admin
    const { data: target } = await adminSupabase
      .from('profiles')
      .select('id, org_id, org_role, role')
      .eq('id', userId)
      .single()

    if (!target || target.org_id !== profile.org_id) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (!reactivate && (target.org_role === 'admin' || target.role === 'admin')) {
      return new Response(JSON.stringify({ error: 'Change this person to a non-admin role first, then remove them.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Deactivate, never delete: their proposals, jobs, tickets and history stay intact
    // (deleting would cascade away job schedules, KPI/goal targets and team memberships).
    const { error: profileErr } = await adminSupabase.from('profiles')
      .update({ deactivated_at: reactivate ? null : new Date().toISOString() })
      .eq('id', userId)
    if (profileErr) throw new Error(`Could not update the profile: ${profileErr.message}`)

    // Block or restore login
    const banRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
      method: 'PUT',
      headers: { 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ban_duration: reactivate ? 'none' : '876000h' }),
    })
    if (!banRes.ok) {
      // Undo the profile change so the two never disagree
      await adminSupabase.from('profiles').update({ deactivated_at: reactivate ? new Date().toISOString() : null }).eq('id', userId)
      throw new Error(`Could not ${reactivate ? 'restore' : 'block'} their login (${banRes.status})`)
    }

    // Stop push notifications to their devices
    if (!reactivate) await adminSupabase.from('push_tokens').delete().eq('user_id', userId)

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message ?? 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
