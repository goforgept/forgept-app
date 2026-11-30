import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { oauthStarter, signState } from '../_shared/oauthState.ts'

serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const who = await oauthStarter(req, true)
    if (!who.profile) {
      return new Response(JSON.stringify({ error: who.error }), { status: who.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const clientId = Deno.env.get('QBO_CLIENT_ID')!
    const redirectUri = Deno.env.get('QBO_REDIRECT_URI')!
    const scope = 'com.intuit.quickbooks.accounting com.intuit.quickbooks.payment'
    const state = await signState('qbo', { org_id: who.profile.org_id })

    const authUrl = `https://appcenter.intuit.com/connect/oauth2?` +
      `client_id=${clientId}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(scope)}` +
      `&state=${encodeURIComponent(state)}`

    return new Response(JSON.stringify({ url: authUrl }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})