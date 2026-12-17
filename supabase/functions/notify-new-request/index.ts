import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendEmail } from "../_shared/email.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

// Plain text only: escape HTML and cap length so nothing sent here can add links or markup to the email.
const clean = (v: unknown, max: number) =>
  String(v ?? '').trim().slice(0, max)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i
const RECENT_MINUTES = 10

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const body = await req.json().catch(() => ({}))
    const rawEmail = String(body?.email ?? '').trim().toLowerCase()
    const fullName = clean(body?.fullName, 120)
    const companyName = clean(body?.companyName, 160)

    // Blank or junk calls (bots hitting the URL directly) get dropped, no email.
    if (!fullName || !companyName || !EMAIL_RE.test(rawEmail) || rawEmail.length > 254) {
      return json({ error: 'Missing or invalid fields' }, 400)
    }

    // Only email when the form actually saved a request for this address in the last few minutes.
    // One quick lookup — the form calls this right after saving, so real requests come through instantly.
    // If the lookup itself fails, still send (validated + escaped) so a real request is never missed.
    try {
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      const since = new Date(Date.now() - RECENT_MINUTES * 60_000).toISOString()
      const { data, error } = await db.from('access_requests')
        .select('id').ilike('email', rawEmail.replace(/[\\%_]/g, (c) => `\\${c}`)).gte('created_at', since).limit(1)
      if (!error && !data?.length) return json({ error: 'No matching request' }, 404)
      if (error) console.error('notify-new-request lookup failed:', error.message)
    } catch (e) {
      console.error('notify-new-request lookup failed:', e)
    }

    const email = clean(rawEmail, 254)
    const role = clean(body?.role, 80)
    const notes = clean(body?.notes, 2000).replace(/\n/g, '<br/>')

    await sendEmail({
      to:      'goforgept@gmail.com',
      subject: `New Access Request — ${String(body.companyName).trim().slice(0, 160).replace(/[\r\n]+/g, ' ')}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #0F1C2E;">New Access Request</h2>
          <p><strong>Name:</strong> ${fullName}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Company:</strong> ${companyName}</p>
          <p><strong>Role:</strong> ${role || '—'}</p>
          <p><strong>Notes:</strong> ${notes || '—'}</p>
          <br/>
          <a href="https://app.goforgept.com/superadmin" style="background: #C8622A; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">
            Review in Console
          </a>
        </div>
      `,
      fromName: 'ForgePt.',
    })

    return json({ success: true })
  } catch (err: any) {
    console.error('notify-new-request error:', err)
    return json({ error: 'Could not send notification' }, 500)
  }
})
