import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { oauthStarter, signState } from "../_shared/oauthState.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const who = await oauthStarter(req, false)
    if (!who.profile) {
      return new Response(JSON.stringify({ error: who.error }), { status: who.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const clientId = Deno.env.get('MICROSOFT_CLIENT_ID')
    const tenantId = Deno.env.get('MICROSOFT_TENANT_ID')
    const redirectUri = Deno.env.get('MICROSOFT_REDIRECT_URI')

    if (!clientId || !tenantId || !redirectUri) {
      return new Response(JSON.stringify({ error: 'Missing Microsoft credentials' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Signed: the callback only accepts states we issued for this signed-in user
    const state = await signState('microsoft', { org_id: who.profile.org_id, user_id: who.profile.id })

    const scopes = [
      'Calendars.ReadWrite',
      'OnlineMeetings.ReadWrite',
      'offline_access',
      'User.Read',
    ].join(' ')

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: scopes,
      state,
      response_mode: 'query',
      prompt: 'consent', // always show consent so we always get refresh token
    })

    // Use common endpoint to support both personal and work accounts
    const url = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`

    return new Response(JSON.stringify({ url }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})