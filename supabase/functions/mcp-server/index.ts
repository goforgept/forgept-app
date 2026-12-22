import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { ensureOrderForWon, isManufacturerOrg } from "../_shared/wonOrder.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { normalizeLinkedIn, updateContact, listTags, tagRecord, tagNamesFor, clientIdsWithTag, proposalIdsWithTag, TAG_TOOL_SCHEMAS } from "../_shared/crm.ts"

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
}

const MCP_BASE_URL = 'https://app.goforgept.com/api/mcp'
// OAuth authorization server = the app root (matches public/.well-known/oauth-authorization-server)
const AUTH_ISSUER = 'https://app.goforgept.com'
// RFC 9728 protected-resource metadata, served via vercel.json rewrites
const RESOURCE_METADATA_URL = 'https://app.goforgept.com/.well-known/oauth-protected-resource/api/mcp'
// Protocol versions this server speaks (newest first)
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const WWW_AUTH = `Bearer realm="ForgePt MCP", scope="agent:mcp", resource_metadata="${RESOURCE_METADATA_URL}"`
const APP_URL      = 'https://app.goforgept.com'

async function sha256hex(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function sha256base64url(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

function generateApiKey(): string {
  const arr = new Uint8Array(24)
  crypto.getRandomValues(arr)
  return 'fpk_' + Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('')
}

// ─── Tool definitions (MCP format) ───────────────────────────────────────────

const TOOLS = [
  {
    name: "search_clients",
    description: "Search for clients by name, company, or email, optionally limited to clients with a tag",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "Search term" },
      tag: { type: "string", description: "Only clients with this tag (tag name, case-insensitive)" },
    }, required: [] },
  },
  ...Object.entries(TAG_TOOL_SCHEMAS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.schema })),
  {
    name: "get_client_overview",
    description: "Get a full snapshot of a client — proposals, service tickets, and tasks",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name to look up" },
        include_all: { type: "boolean", description: "Include Won/Lost proposals and closed tickets (default false — only open items)" },
      },
      required: ["company"],
    },
  },
  {
    name: "create_client",
    description: "Create a new client/company",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, client_name: { type: "string" }, email: { type: "string" },
        phone: { type: "string" }, address: { type: "string" }, city: { type: "string" },
        state: { type: "string" }, zip: { type: "string" }, website: { type: "string" },
        industry: { type: "string" }, notes: { type: "string" },
        linkedin_url: { type: "string", description: "Company LinkedIn page, e.g. linkedin.com/company/acme" },
      },
      required: ["company"],
    },
  },
  {
    name: "update_client",
    description: "Update fields on an existing client account",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, email: { type: "string" }, phone: { type: "string" },
        address: { type: "string" }, city: { type: "string" }, state: { type: "string" },
        zip: { type: "string" }, website: { type: "string" }, industry: { type: "string" }, notes: { type: "string" },
        linkedin_url: { type: "string", description: "Company LinkedIn page, e.g. linkedin.com/company/acme" },
      },
      required: ["company"],
    },
  },
  {
    name: "create_contact",
    description: "Add a contact person to an existing client account",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, full_name: { type: "string" }, email: { type: "string" },
        phone: { type: "string" }, title: { type: "string" }, is_primary: { type: "boolean" },
        linkedin_url: { type: "string", description: "Person's LinkedIn profile, e.g. linkedin.com/in/jane-smith" },
      },
      required: ["company", "full_name"],
    },
  },
  {
    name: "search_proposals",
    description: "Search proposals by client name, proposal name, status, or pipeline stage",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term — company name, proposal name, or rep name" },
        status: { type: "string", description: "Filter by proposal status: Draft, Sent, Won, Lost" },
        stage: { type: "string", description: "Filter by pipeline stage name, e.g. Lead, Qualified, Proposal Sent" },
        include_all: { type: "boolean", description: "Include Won, Lost, and expired proposals (default false — only open pipeline)" },
        tag: { type: "string", description: "Only proposals with this tag, on the proposal itself or on its client" },
      },
      required: [],
    },
  },
  {
    name: "get_proposal_bom",
    description: "Get the full bill of materials (BOM), labor, and totals for a proposal",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" },
        company: { type: "string", description: "Client company name (used if proposal_name not known)" },
      },
      required: [],
    },
  },
  {
    name: "create_proposal",
    description: "Create a new proposal shell",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" }, company: { type: "string" },
        client_name: { type: "string" }, client_email: { type: "string" },
        proposal_value: { type: "number" },
      },
      required: ["proposal_name"],
    },
  },
  {
    name: "update_proposal",
    description: "Update a proposal's pipeline stage, close date, or estimated value",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" }, company: { type: "string" },
        stage_name: { type: "string" }, close_date: { type: "string" }, proposal_value: { type: "number" },
      },
      required: [],
    },
  },
  {
    name: "update_proposal_status",
    description: "Mark a proposal as Won or Lost. Always search for the proposal first to confirm which one.",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" }, company: { type: "string" },
        status: { type: "string", enum: ["Won", "Lost"] },
        confirmed: { type: "boolean", description: "Must be true — user has confirmed" },
      },
      required: ["status", "confirmed"],
    },
  },
  {
    name: "add_bom_item",
    description: "Add a single product or line item to a proposal BOM. For adding multiple items at once (e.g. a full BOM from a drawing or external source like Brivo), use add_bom_items instead.",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Name of the proposal to add the item to" },
        company: { type: "string", description: "Client company (used if proposal_name not known)" },
        section_name: { type: "string", description: "Section name (e.g. 'Access Control', 'Cameras'). Created if it doesn't exist." },
        location_name: { type: "string", description: "Location/floor this section belongs to (e.g. 'Floor 1', 'Server Room'). Only needed when the BOM uses location grouping." },
        item_name: { type: "string", description: "Product name or description" },
        part_number: { type: "string", description: "Manufacturer part number" },
        manufacturer: { type: "string", description: "Manufacturer name" },
        category: { type: "string", description: "Product category" },
        quantity: { type: "number", description: "Quantity (default 1)" },
        unit: { type: "string", description: "Unit of measure, e.g. 'ea', 'ft' (default 'ea')" },
        your_cost: { type: "number", description: "Your dealer cost per unit" },
        customer_price: { type: "number", description: "Customer sell price per unit" },
        msrp: { type: "number", description: "Manufacturer suggested retail price (MSRP) per unit" },
        notes: { type: "string", description: "Line item notes" },
      },
      required: ["item_name"],
    },
  },
  {
    name: "add_bom_items",
    description: "Add multiple items to a proposal BOM in one call. Supports three sources: (1) items from an external MCP like Brivo with their own pricing, (2) raw items with no pricing yet, (3) items looked up from the ForgePt product library. Each item can target a different section.",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Name of the proposal" },
        company: { type: "string", description: "Client company (used if proposal_name not known)" },
        items: {
          type: "array",
          description: "Array of items to add",
          items: {
            type: "object",
            properties: {
              item_name: { type: "string", description: "Product name or description" },
              part_number: { type: "string", description: "Manufacturer part number" },
              manufacturer: { type: "string", description: "Manufacturer name (e.g. 'Brivo', 'Axis')" },
              category: { type: "string", description: "Product category (e.g. 'Access Control', 'Camera')" },
              quantity: { type: "number", description: "Quantity" },
              unit: { type: "string", description: "Unit of measure, e.g. 'ea', 'ft'" },
              section_name: { type: "string", description: "Section to add this item to. Created if it doesn't exist." },
              location_name: { type: "string", description: "Location/floor this section belongs to (e.g. 'Floor 1'). Only needed when the BOM uses location grouping." },
              your_cost: { type: "number", description: "Your dealer cost per unit (from external source or manual)" },
              customer_price: { type: "number", description: "Customer sell price per unit" },
              msrp: { type: "number", description: "MSRP per unit (pass through from manufacturer MCP)" },
              notes: { type: "string" },
            },
            required: ["item_name", "quantity"],
          },
        },
      },
      required: ["items"],
    },
  },
  {
    name: "get_expiring_quotes",
    description: "Get quotes that are expired or expiring soon. Returns two lists: already expired (status still Sent, past quote_expires_at) and expiring within a given number of days. Useful for follow-up and renewal workflows.",
    inputSchema: {
      type: "object",
      properties: {
        days_ahead: { type: "number", description: "How many days ahead to look for expiring quotes (default 10)" },
      },
      required: [],
    },
  },
  {
    name: "get_pipeline_summary",
    description: "Get a summary of the current sales pipeline — counts and values by stage",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "get_deal_summary",
    description: "Get a full summary of where a deal stands — proposal details, recent activity, open tasks",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" },
        company: { type: "string", description: "Client company name (used if proposal_name not known)" },
      },
      required: [],
    },
  },
  {
    name: "log_activity",
    description: "Log a call, email, meeting, or note against a client or proposal",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["call", "email", "meeting", "note"] },
        title: { type: "string" }, body: { type: "string" },
        outcome: { type: "string", enum: ["connected", "voicemail", "no_answer", "held", "no_show"], description: "Optional. Calls: connected, voicemail, no_answer. Meetings: held, no_show." },
        company: { type: "string" }, proposal_name: { type: "string" },
        follow_up_date: { type: "string", description: "YYYY-MM-DD" },
      },
      required: ["type", "title"],
    },
  },
  {
    name: "create_task",
    description: "Create a CRM task or follow-up",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" }, due_date: { type: "string" },
        client_name: { type: "string" },
      },
      required: ["title"],
    },
  },
  {
    name: "create_service_ticket",
    description: "Create a new service ticket",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" }, description: { type: "string" },
        client_name: { type: "string" },
        priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
      },
      required: ["title"],
    },
  },
  {
    name: "schedule_meeting",
    description: "Schedule a meeting with a client",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, title: { type: "string" }, date: { type: "string" },
        time: { type: "string" }, duration_minutes: { type: "number" },
        meeting_type: { type: "string", enum: ["Sales Call", "Demo", "Follow-up", "Site Visit", "Kickoff", "Check-in", "Other"] },
        is_virtual: { type: "boolean" }, notes: { type: "string" },
      },
      required: ["company", "title", "date"],
    },
  },
  {
    name: "search_products",
    description: "Search products by name, part number, manufacturer, or category: the org's product library, its enabled price-sheet catalogs, and (for manufacturers) its own product catalog with MSRP and partner tier prices",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }, category: { type: "string" }, manufacturer: { type: "string" },
      },
      required: [],
    },
  },
  {
    name: "get_inventory",
    description: "Look up inventory stock levels",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        filter: { type: "string", enum: ["all", "low_stock", "out_of_stock"] },
        warehouse: { type: "string" },
      },
      required: [],
    },
  },
  {
    name: "get_recent_activity",
    description: "Get recent clients, proposals, or service tickets",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["clients", "proposals", "tickets"] },
        limit: { type: "number" },
        include_all: { type: "boolean", description: "Include Won/Lost proposals and closed tickets (default false)" },
      },
      required: ["type"],
    },
  },
  {
    name: "create_invoice",
    description: "Create a draft invoice for a client",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, proposal_name: { type: "string" },
        amount: { type: "number" }, due_days: { type: "number" }, description: { type: "string" },
      },
      required: ["company", "amount"],
    },
  },
  {
    name: "get_proposal_sow",
    description: "Get the current scope of work (SOW) text for a proposal",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" },
        company: { type: "string", description: "Client company name (used if proposal_name not known)" },
      },
      required: [],
    },
  },
  {
    name: "update_proposal_sow",
    description: "Write or update the scope of work (SOW) for a proposal. IMPORTANT: Always ask the user what they want the SOW to say before calling this tool — never generate or write a SOW on your own initiative. Only call this after the user has explicitly told you the content to write or confirmed they want you to draft it.",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" },
        company: { type: "string", description: "Client company name (used if proposal_name not known)" },
        content: { type: "string", description: "The SOW text to write. Markdown is supported." },
        mode: { type: "string", enum: ["replace", "append"], description: "replace overwrites the full SOW; append adds after existing content (default: replace)" },
        confirmed: { type: "boolean", description: "Must be true — user has explicitly asked you to write or update the SOW" },
      },
      required: ["content", "confirmed"],
    },
  },
  {
    name: "get_drawing_analysis",
    description: "Get the AI drawing analysis results for a proposal's floor plan — device counts by category as identified from the uploaded drawing",
    inputSchema: {
      type: "object",
      properties: {
        proposal_name: { type: "string" },
        company: { type: "string", description: "Client company name (used if proposal_name not known)" },
      },
      required: [],
    },
  },
  {
    name: "get_reports",
    description: "Pull revenue, pipeline, or win-rate reports",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["revenue_by_rep", "win_rate", "pipeline_value", "top_clients"] },
        period_days: { type: "number" },
      },
      required: ["type"],
    },
  },
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** A manufacturer partner tier's % off MSRP for a product category (category override, else the tier default). */
function tierDiscount(tier: any, category: string | null): number {
  const cats = tier?.category_discounts || {}
  const key = Object.keys(cats).find(k => k.trim().toLowerCase() === (category || '').trim().toLowerCase())
  const pct = key != null && Number.isFinite(Number(cats[key])) ? Number(cats[key]) : (Number(tier?.default_discount_percent) || 0)
  return Math.min(100, Math.max(0, pct))
}

async function findProposalByCompany(supabase: any, orgId: string, company: string, includeWonLost = false): Promise<any> {
  // Prefer proposals linked via client_id FK so the client record stays connected
  const { data: client } = await supabase.from("clients")
    .select("id").eq("org_id", orgId).ilike("company", `%${company}%`).limit(1).maybeSingle()
  if (client) {
    let q = supabase.from("proposals").select("id, proposal_name, company, client_id")
      .eq("org_id", orgId).eq("client_id", client.id)
    if (!includeWonLost) q = q.not("status", "in", '("Won","Lost")')
    const { data } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle()
    if (data) return data
  }
  // Fall back to text match (proposals not yet linked to a client record)
  let q = supabase.from("proposals").select("id, proposal_name, company, client_id")
    .eq("org_id", orgId).ilike("company", `%${company}%`)
  if (!includeWonLost) q = q.not("status", "in", '("Won","Lost")')
  const { data } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle()
  return data || null
}

async function resolveOrCreateSection(supabase: any, proposalId: string, orgId: string, sectionName: string | null, locationName: string | null = null): Promise<{ id: string } | { error: string }> {
  if (sectionName) {
    let q = supabase.from("proposal_sections").select("id").eq("proposal_id", proposalId).ilike("name", `%${sectionName}%`)
    if (locationName) q = q.ilike("location_name", `%${locationName}%`)
    const { data: sec } = await q.limit(1).maybeSingle()
    if (sec) return { id: sec.id }
    // Create named section
    const { data: newSec, error: insertErr } = await supabase.from("proposal_sections").insert({
      proposal_id: proposalId, org_id: orgId, name: sectionName, sort_order: 999,
      ...(locationName ? { location_name: locationName } : {}),
    }).select("id").single()
    if (insertErr) return { error: `Section create failed: ${insertErr.message}` }
    if (!newSec?.id) return { error: "Section insert returned no id" }
    return { id: newSec.id }
  }
  // Fall back to first existing section
  const { data: firstSec } = await supabase.from("proposal_sections")
    .select("id").eq("proposal_id", proposalId).order("sort_order").limit(1).maybeSingle()
  if (firstSec) return { id: firstSec.id }
  // Create a default section
  const { data: newSec, error: insertErr } = await supabase.from("proposal_sections").insert({
    proposal_id: proposalId, org_id: orgId, name: "Products", sort_order: 0,
  }).select("id").single()
  if (insertErr) return { error: `Default section create failed: ${insertErr.message}` }
  if (!newSec?.id) return { error: "Default section insert returned no id" }
  return { id: newSec.id }
}

// ─── Tool execution ───────────────────────────────────────────────────────────

const OUTCOMES_BY_TYPE: Record<string, string[]> = { call: ["connected", "voicemail", "no_answer"], meeting: ["held", "no_show"] }
const validOutcome = (type: string, outcome: unknown) =>
  typeof outcome === "string" && (OUTCOMES_BY_TYPE[type] || []).includes(outcome) ? outcome : null

async function executeTool(name: string, input: any, supabase: any, orgId: string, userId: string | null): Promise<any> {
  switch (name) {

    case "search_clients": {
      let query = supabase.from("clients")
        .select("id, company, client_name, email, phone, client_tags(tags(name))")
        .eq("org_id", orgId)
      if (input.tag) {
        const ids = await clientIdsWithTag(supabase, orgId, input.tag)
        if (ids === null) return { results: [], note: `No tag named "${input.tag}". Use list_tags to see tags.` }
        if (!ids.length) return { results: [] }
        query = query.in("id", ids)
      }
      if (input.query) {
        const q = `%${input.query}%`
        query = query.or(`company.ilike.${q},client_name.ilike.${q},email.ilike.${q}`)
      }
      const { data } = await query.limit(input.tag ? 100 : 5)
      return { results: (data || []).map((c: any) => ({ ...c, tags: (c.client_tags || []).map((l: any) => l.tags?.name).filter(Boolean), client_tags: undefined })) }
    }

    case "list_tags": {
      return await listTags(supabase, orgId)
    }

    case "tag_record": {
      return await tagRecord(supabase, orgId, userId, input)
    }

    case "get_client_overview": {
      const { data: client } = await supabase.from("clients")
        .select("id, company, client_name, email, phone, address, city, state, website, linkedin_url, notes")
        .eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      // Manufacturer partner tier (separate query: the column only exists once tiers are set up)
      const { data: tierRow, error: tierErr } = await supabase.from("clients").select("pricing_tier_id, pricing_tiers(name)").eq("id", client.id).maybeSingle()
      if (!tierErr && tierRow?.pricing_tier_id) Object.assign(client, { pricing_tier_id: tierRow.pricing_tier_id, partner_tier: tierRow.pricing_tiers?.name || null })
      const { data: contacts } = await supabase.from("client_contacts")
        .select("full_name, title, email, phone, linkedin_url, is_primary")
        .eq("org_id", orgId).eq("client_id", client.id)
        .order("is_primary", { ascending: false }).order("full_name").limit(25)
      let proposalsQ = supabase.from("proposals").select("id, proposal_name, status, proposal_value")
        .eq("org_id", orgId).eq("client_id", client.id).limit(10)
      if (!input.include_all) proposalsQ = proposalsQ.not("status", "in", '("Won","Lost")')
      let ticketsQ = supabase.from("service_tickets").select("id, title, status, priority")
        .eq("org_id", orgId).eq("client_id", client.id).limit(10)
      if (!input.include_all) ticketsQ = ticketsQ.neq("status", "closed")
      const [{ data: proposals }, { data: tickets }, { data: tasks }] = await Promise.all([
        proposalsQ,
        ticketsQ,
        supabase.from("tasks").select("id, title, due_date, completed")
          .eq("org_id", orgId).eq("client_id", client.id).eq("completed", false).limit(5),
      ])
      const clientTags = await tagNamesFor(supabase, "client", client.id)
      return { client: { ...client, tags: clientTags }, contacts: contacts || [], proposals: proposals || [], tickets: tickets || [], pending_tasks: tasks || [] }
    }

    case "create_client": {
      const li = normalizeLinkedIn(input.linkedin_url)
      if ("error" in li) return { error: li.error }
      const { data, error } = await supabase.from("clients").insert({
        linkedin_url: li.url,
        org_id: orgId, company: input.company, client_name: input.client_name || null,
        email: input.email || null, phone: input.phone || null, address: input.address || null,
        city: input.city || null, state: input.state || null, zip: input.zip || null,
        website: input.website || null, industry: input.industry || null, notes: input.notes || null,
      }).select("id, company").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, company: data.company, action: "created_client" }
    }

    case "update_client": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      const updates: Record<string, any> = {}
      const fields = ["email","phone","address","city","state","zip","website","industry","notes"]
      for (const f of fields) if (input[f] !== undefined) updates[f] = input[f]
      if (input.linkedin_url !== undefined) {
        const li = normalizeLinkedIn(input.linkedin_url)
        if ("error" in li) return { error: li.error }
        updates.linkedin_url = li.url
      }
      if (Object.keys(updates).length === 0) return { error: "No fields provided to update." }
      const { error } = await supabase.from("clients").update(updates).eq("id", client.id)
      if (error) return { error: error.message }
      return { success: true, company: client.company, updated_fields: Object.keys(updates), action: "updated_client" }
    }

    case "create_contact": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}". Create the company first.` }
      const li = normalizeLinkedIn(input.linkedin_url)
      if ("error" in li) return { error: li.error }
      const { data, error } = await supabase.from("client_contacts").insert({
        org_id: orgId, client_id: client.id, full_name: input.full_name,
        email: input.email || null, phone: input.phone || null,
        title: input.title || null, is_primary: input.is_primary || false, notes: "",
        linkedin_url: li.url,
      }).select("id, full_name").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, full_name: data.full_name, company: client.company, action: "created_contact" }
    }

    case "update_contact": {
      return await updateContact(supabase, orgId, input)
    }

    case "search_proposals": {
      let query = supabase.from("proposals")
        .select("id, proposal_name, company, client_name, status, proposal_value, created_at, quote_expires_at, pipeline_stages(name)")
        .eq("org_id", orgId).order("created_at", { ascending: false }).limit(25)
      if (input.status) query = query.ilike("status", `%${input.status}%`)
      else if (!input.include_all) query = query.not("status", "in", '("Won","Lost")')
      if (input.query) {
        const q = `%${input.query}%`
        query = query.or(`proposal_name.ilike.${q},company.ilike.${q},client_name.ilike.${q}`)
      }
      if (input.tag) {
        const ids = await proposalIdsWithTag(supabase, orgId, input.tag)
        if (ids === null) return { results: [], note: `No tag named "${input.tag}". Use list_tags to see tags.` }
        if (!ids.length) return { results: [] }
        query = query.in("id", ids)
      }
      const { data } = await query
      const results = (data || []).map((p: any) => ({
        ...p,
        pipeline_stage: p.pipeline_stages?.name || null,
        pipeline_stages: undefined,
      }))
      if (input.stage) {
        const stageFilter = input.stage.toLowerCase()
        return { results: results.filter((p: any) => p.pipeline_stage?.toLowerCase().includes(stageFilter)) }
      }
      return { results }
    }

    case "get_proposal_bom": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals")
          .select("id, proposal_name, company, client_name, status, proposal_value, total_your_cost, total_gross_margin_percent, quote_number, quote_expires_at")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
        if (proposal) {
          const { data: full } = await supabase.from("proposals")
            .select("id, proposal_name, company, client_name, status, proposal_value, total_your_cost, total_gross_margin_percent, quote_number, quote_expires_at")
            .eq("id", proposal.id).single()
          if (full) proposal = full
        }
      }
      if (!proposal) return { error: "No matching proposal found." }

      const { data: sections } = await supabase.from("proposal_sections")
        .select("id, name, location_name, include_labor, labor_items, shipping_fee, shipping_description")
        .eq("proposal_id", proposal.id).order("order_index")

      const { data: items } = await supabase.from("bom_line_items")
        .select("id, section_id, item_name, manufacturer, part_number_sku, quantity, unit, category, your_cost_unit, customer_price_unit, customer_price_total, msrp_unit, pricing_status, notes, source")
        .eq("proposal_id", proposal.id).order("sort_order", { ascending: true })

      const sectionMap: Record<string, any[]> = {}
      const unsectioned: any[] = []
      for (const s of (sections || [])) sectionMap[s.id] = []
      for (const item of (items || [])) {
        if (item.section_id && sectionMap[item.section_id]) sectionMap[item.section_id].push(item)
        else unsectioned.push(item)
      }

      const sectionsOut = (sections || []).map(s => ({
        id: s.id,
        name: s.name,
        location: s.location_name || null,
        include_labor: s.include_labor,
        labor_items: s.labor_items || [],
        shipping_fee: s.shipping_fee ? parseFloat(s.shipping_fee) : null,
        shipping_description: s.shipping_description || null,
        items: (sectionMap[s.id] || []).map(i => ({
          id: i.id, name: i.item_name, part_number: i.part_number_sku, manufacturer: i.manufacturer,
          qty: i.quantity, unit: i.unit || 'ea',
          your_cost: i.your_cost_unit, customer_price: i.customer_price_unit,
          customer_total: i.customer_price_total, msrp: i.msrp_unit,
          pricing_status: i.pricing_status, category: i.category, notes: i.notes,
        })),
      }))

      // Group by location when any section has a location_name
      const hasLocations = sectionsOut.some(s => s.location)
      const locationGroups: Record<string, any[]> = {}
      if (hasLocations) {
        for (const s of sectionsOut) {
          const loc = s.location || 'General'
          if (!locationGroups[loc]) locationGroups[loc] = []
          locationGroups[loc].push(s)
        }
      }

      return {
        proposal: {
          name: proposal.proposal_name, company: proposal.company, client: proposal.client_name,
          status: proposal.status, quote_number: proposal.quote_number,
          expires: proposal.quote_expires_at,
          customer_total: proposal.proposal_value, your_cost: proposal.total_your_cost,
          margin_pct: proposal.total_gross_margin_percent,
        },
        ...(hasLocations
          ? { locations: Object.entries(locationGroups).map(([location, secs]) => ({ location, sections: secs })) }
          : { sections: sectionsOut }
        ),
        ...(unsectioned.length > 0 ? { unsectioned_items: unsectioned.map(i => ({ id: i.id, name: i.item_name, qty: i.quantity })) } : {}),
      }
    }

    case "create_proposal": {
      const { data: profile } = userId
        ? await supabase.from("profiles").select("full_name, email").eq("id", userId).single()
        : { data: null }
      // Look up client to get client_id for proper linking
      let clientId: string | null = null
      let resolvedCompany: string | null = input.company || null
      if (input.company) {
        const { data: client } = await supabase.from("clients")
          .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
        if (client) { clientId = client.id; resolvedCompany = client.company }
      }
      const { data, error } = await supabase.from("proposals").insert({
        org_id: orgId, user_id: userId || null,
        proposal_name: input.proposal_name, company: resolvedCompany,
        client_id: clientId,
        client_name: input.client_name || null, client_email: input.client_email || null,
        proposal_value: input.proposal_value || 0, status: "Draft",
        rep_name: profile?.full_name || null, rep_email: profile?.email || null,
        quote_expires_at: (() => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().split('T')[0] })(),
      }).select("id, proposal_name").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, proposal_name: data.proposal_name, client_linked: !!clientId, action: "created_proposal" }
    }

    case "update_proposal": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
      }
      if (!proposal) return { error: "No matching proposal found." }
      const updates: Record<string, any> = {}
      if (input.close_date) updates.close_date = input.close_date
      if (input.proposal_value !== undefined) updates.proposal_value = input.proposal_value
      if (input.stage_name) {
        const { data: stage } = await supabase.from("pipeline_stages")
          .select("id").eq("org_id", orgId).ilike("name", `%${input.stage_name}%`).limit(1).maybeSingle()
        if (!stage) return { error: `No pipeline stage matching "${input.stage_name}".` }
        updates.pipeline_stage_id = stage.id
      }
      if (Object.keys(updates).length === 0) return { error: "No fields to update." }
      const { error } = await supabase.from("proposals").update(updates).eq("id", proposal.id)
      if (error) return { error: error.message }
      return { success: true, proposal_name: proposal.proposal_name, updated_fields: Object.keys(updates), action: "updated_proposal" }
    }

    case "update_proposal_status": {
      if (!input.confirmed) return { error: "User confirmation required before marking Won or Lost." }
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, status")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
      }
      if (!proposal) return { error: "No matching proposal found." }
      if (proposal.status === input.status) return { error: `Already marked ${input.status}.` }
      if (input.status === "Won" && await isManufacturerOrg(supabase, orgId)) {
        // Manufacturers: Won → an order on the Orders page, not a job
        const res = await ensureOrderForWon(supabase, proposal.id)
        if (res.error) console.error("won order:", res.error)
      } else if (input.status === "Won") {
        const { data: existingJob } = await supabase.from("jobs").select("id").eq("proposal_id", proposal.id).maybeSingle()
        if (!existingJob) {
          const { data: orgData } = await supabase.from("organizations").select("job_counter").eq("id", orgId).single()
          const jobNumber = `JOB-${orgData?.job_counter || 1000}`
          await supabase.from("organizations").update({ job_counter: (orgData?.job_counter || 1000) + 1 }).eq("id", orgId)
          await supabase.from("jobs").insert({ org_id: orgId, proposal_id: proposal.id, job_number: jobNumber, name: proposal.proposal_name, status: "Pending" })
        }
      }
      const { error } = await supabase.from("proposals").update({ status: input.status }).eq("id", proposal.id)
      if (error) return { error: error.message }
      return { success: true, proposal_name: proposal.proposal_name, status: input.status, action: "updated_proposal_status" }
    }

    case "add_bom_item": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, client_id")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
      }
      if (!proposal) return { error: "No matching proposal found. Provide proposal_name or company." }

      const secResult = await resolveOrCreateSection(supabase, proposal.id, orgId, input.section_name, input.location_name || null)
      if ("error" in secResult) return { error: secResult.error }
      const sectionId = secResult.id

      const qty = input.quantity ?? 1
      const cost = input.your_cost ?? null
      const price = input.customer_price ?? null
      const { data: item, error } = await supabase.from("bom_line_items").insert({
        proposal_id: proposal.id, section_id: sectionId, org_id: orgId, source: "agent",
        item_name: input.item_name, part_number_sku: input.part_number || null,
        manufacturer: input.manufacturer || null, category: input.category || null,
        quantity: qty, unit: input.unit || "ea",
        your_cost_unit: cost, customer_price_unit: price,
        customer_price_total: price != null ? price * qty : null,
        msrp_unit: input.msrp ?? null,
        markup_percent: cost && price ? Math.round(((price - cost) / cost) * 100) : null,
        pricing_status: cost != null ? "Confirmed" : "Needs Pricing",
        notes: input.notes || null, sort_order: 9999,
      }).select("id, item_name, quantity").single()
      if (error) return { error: error.message }
      return { success: true, id: item.id, item_name: item.item_name, quantity: item.quantity, proposal_name: proposal.proposal_name, action: "added_bom_item" }
    }

    case "add_bom_items": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, client_id")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
      }
      if (!proposal) return { error: "No matching proposal found. Provide proposal_name or company." }

      const items: any[] = input.items || []
      if (items.length === 0) return { error: "No items provided." }

      // Pre-resolve/create all unique sections in one pass, keyed by "location||section"
      const sectionCache: Record<string, string | null> = {}
      const uniqueSectionKeys = [...new Set(items.map((i: any) => `${i.location_name || ''}||${i.section_name || ''}`))]
      for (const key of uniqueSectionKeys) {
        const [loc, sec] = key.split('||')
        const r = await resolveOrCreateSection(supabase, proposal.id, orgId, sec || null, loc || null)
        sectionCache[key] = "error" in r ? null : r.id
      }

      const rows = items.map((item: any, idx: number) => {
        const qty = item.quantity ?? 1
        const cost = item.your_cost ?? null
        const price = item.customer_price ?? null
        const cacheKey = `${item.location_name || ''}||${item.section_name || ''}`
        return {
          proposal_id: proposal.id,
          section_id: sectionCache[cacheKey] || null,
          org_id: orgId,
          source: "agent",
          item_name: item.item_name,
          part_number_sku: item.part_number || null,
          manufacturer: item.manufacturer || null,
          category: item.category || null,
          quantity: qty,
          unit: item.unit || "ea",
          your_cost_unit: cost,
          customer_price_unit: price,
          customer_price_total: price != null ? price * qty : null,
          msrp_unit: item.msrp ?? null,
          markup_percent: cost && price ? Math.round(((price - cost) / cost) * 100) : null,
          pricing_status: cost != null ? "Confirmed" : "Needs Pricing",
          notes: item.notes || null,
          sort_order: idx,
        }
      })

      const { error } = await supabase.from("bom_line_items").insert(rows)
      if (error) return { error: error.message }

      const pricedCount = rows.filter(r => r.pricing_status === "Confirmed").length
      const totalCustomer = rows.reduce((s, r) => s + (r.customer_price_total || 0), 0)
      return {
        success: true, proposal_name: proposal.proposal_name,
        items_added: rows.length,
        priced: pricedCount, needs_pricing: rows.length - pricedCount,
        customer_total: totalCustomer > 0 ? `$${totalCustomer.toFixed(2)}` : null,
        action: "added_bom_items",
      }
    }

    case "get_expiring_quotes": {
      const daysAhead = input.days_ahead ?? 10
      const today = new Date().toISOString().split("T")[0]
      const futureDate = new Date(Date.now() + daysAhead * 86400000).toISOString().split("T")[0]

      const { data } = await supabase.from("proposals")
        .select("id, proposal_name, company, client_name, rep_name, proposal_value, quote_expires_at, status")
        .eq("org_id", orgId)
        .eq("status", "Sent")
        .not("quote_expires_at", "is", null)
        .lte("quote_expires_at", futureDate)
        .order("quote_expires_at", { ascending: true })

      const expired: any[] = []
      const expiringSoon: any[] = []

      for (const p of (data || [])) {
        const daysUntil = Math.ceil((new Date(p.quote_expires_at).getTime() - Date.now()) / 86400000)
        const entry = {
          id: p.id,
          proposal_name: p.proposal_name,
          company: p.company || p.client_name || "Unknown",
          rep: p.rep_name || null,
          value: p.proposal_value || 0,
          expires: p.quote_expires_at,
          days_until_expiry: daysUntil,
        }
        if (daysUntil < 0) expired.push({ ...entry, days_expired: Math.abs(daysUntil) })
        else expiringSoon.push(entry)
      }

      return {
        expired: { count: expired.length, quotes: expired },
        expiring_soon: { count: expiringSoon.length, within_days: daysAhead, quotes: expiringSoon },
        total: expired.length + expiringSoon.length,
      }
    }

    case "get_pipeline_summary": {
      const { data: proposals } = await supabase.from("proposals")
        .select("status, proposal_value, pipeline_stages(name)").eq("org_id", orgId)
      const summary: Record<string, { count: number; value: number }> = {}
      for (const p of (proposals || [])) {
        const stage = (p.pipeline_stages as any)?.name || p.status || "Unknown"
        if (!summary[stage]) summary[stage] = { count: 0, value: 0 }
        summary[stage].count++
        summary[stage].value += p.proposal_value || 0
      }
      return { summary }
    }

    case "get_deal_summary": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals")
          .select("id, proposal_name, company, client_name, status, proposal_value, created_at, pipeline_stages(name)")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
        if (proposal && !proposal.pipeline_stages) {
          const { data: full } = await supabase.from("proposals")
            .select("id, proposal_name, company, client_name, status, proposal_value, created_at, pipeline_stages(name)")
            .eq("id", proposal.id).single()
          if (full) proposal = full
        }
      }
      if (!proposal) return { error: "No matching proposal found." }
      const [{ data: activities }, { data: tasks }, { data: emails }] = await Promise.all([
        supabase.from("activities").select("type, title, body, outcome, occurred_at, created_at, profiles(full_name)")
          .eq("proposal_id", proposal.id).order("created_at", { ascending: false }).limit(10),
        supabase.from("tasks").select("title, due_date, completed")
          .eq("org_id", orgId).eq("proposal_id", proposal.id).eq("completed", false).limit(5),
        supabase.from("client_emails").select("subject, sent_at, opened_at, open_count, to_email")
          .eq("proposal_id", proposal.id).order("sent_at", { ascending: false }).limit(5),
      ])
      return {
        proposal: {
          name: proposal.proposal_name, company: proposal.company, contact: proposal.client_name,
          status: proposal.status, stage: (proposal.pipeline_stages as any)?.name || null,
          value: proposal.proposal_value, created: proposal.created_at,
        },
        recent_activity: (activities || []).map((a: any) => ({ type: a.type, title: a.title, notes: a.body, by: a.profiles?.full_name, date: a.created_at })),
        open_tasks: tasks || [],
        email_history: (emails || []).map((e: any) => ({ subject: e.subject, sent: e.sent_at, opened: e.opened_at, open_count: e.open_count, to: e.to_email })),
      }
    }

    case "log_activity": {
      let clientId: string | null = null, proposalId: string | null = null
      if (input.company) {
        const { data: cl } = await supabase.from("clients").select("id")
          .eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      if (input.proposal_name) {
        const { data: pr } = await supabase.from("proposals").select("id, client_id")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        if (pr) { proposalId = pr.id; if (!clientId) clientId = pr.client_id }
      }
      const { error: actErr } = await supabase.from("activities").insert({
        org_id: orgId, user_id: userId || null, client_id: clientId, proposal_id: proposalId,
        type: input.type, title: input.title, body: input.body || null, source: "user",
        outcome: validOutcome(input.type, input.outcome),
        occurred_at: new Date().toISOString(),
      })
      if (actErr) return { error: actErr.message }
      if (input.follow_up_date) {
        const { error: taskErr } = await supabase.from("tasks").insert({
          org_id: orgId, assigned_to: userId || null, created_by: userId || null,
          client_id: clientId, proposal_id: proposalId,
          title: `Follow up: ${input.title}`, due_date: input.follow_up_date,
          priority: "normal", completed: false,
        })
        if (taskErr) return { success: true, type: input.type, title: input.title, follow_up_created: false, follow_up_error: taskErr.message, action: "logged_activity" }
      }
      return { success: true, type: input.type, title: input.title, follow_up_created: !!input.follow_up_date, action: "logged_activity" }
    }

    case "create_task": {
      let clientId: string | null = null
      if (input.client_name) {
        const { data: cl } = await supabase.from("clients").select("id")
          .eq("org_id", orgId).ilike("company", `%${input.client_name}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      const { data, error } = await supabase.from("tasks").insert({
        org_id: orgId, assigned_to: userId || null, created_by: userId || null, title: input.title,
        due_date: input.due_date || null,
        client_id: clientId, priority: "normal", completed: false,
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, action: "created_task" }
    }

    case "create_service_ticket": {
      let clientId: string | null = null
      if (input.client_name) {
        const { data: cl } = await supabase.from("clients").select("id")
          .eq("org_id", orgId).ilike("company", `%${input.client_name}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      const { data, error } = await supabase.from("service_tickets").insert({
        org_id: orgId, title: input.title, description: input.description || null,
        priority: input.priority || "normal", status: "open",
        client_id: clientId, created_by: userId || null,
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, action: "created_ticket" }
    }

    case "schedule_meeting": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      const { data, error } = await supabase.from("tasks").insert({
        org_id: orgId, assigned_to: userId || null, created_by: userId || null,
        client_id: client.id, title: input.title, due_date: input.date,
        start_time: input.time || null, duration_minutes: input.duration_minutes || 60,
        meeting_type: input.meeting_type || "Sales Call", is_virtual: input.is_virtual || false,
        meeting_notes: input.notes || null, completed: false, priority: "normal",
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, company: client.company, date: input.date, action: "scheduled_meeting" }
    }

    case "search_products": {
      const q = input.query ? `%${input.query}%` : null

      // 1. Org's custom product library
      // '*' so spec_sheet_url comes along once that column exists
      let libQuery = supabase.from("product_library")
        .select("*")
        .eq("org_id", orgId).eq("active", true).order("item_name").limit(50)
      if (q) libQuery = libQuery.or(`item_name.ilike.${q},part_number.ilike.${q},manufacturer.ilike.${q},description.ilike.${q}`)
      if (input.category) libQuery = libQuery.ilike("category", `%${input.category}%`)
      if (input.manufacturer) libQuery = libQuery.ilike("manufacturer", `%${input.manufacturer}%`)

      // 2. Org's pricing for product_library items (get best/lowest cost per product)
      const [{ data: libProducts }, { data: pricing }, { data: orgRow }] = await Promise.all([
        libQuery,
        supabase.from("product_library_pricing").select("product_id, your_cost, vendor").eq("org_id", orgId).order("your_cost", { ascending: true }),
        supabase.from("organizations").select("enabled_catalogs, catalog_discounts, org_type, name").eq("id", orgId).single(),
      ])

      // Build a map: product_id → best (lowest) cost entry
      const costMap: Record<string, { cost: number; vendor: string }> = {}
      for (const p of (pricing || [])) {
        if (p.your_cost != null && !costMap[p.product_id]) {
          costMap[p.product_id] = { cost: p.your_cost, vendor: p.vendor || "" }
        }
      }

      const libResults = (libProducts || []).map((p: any) => {
        const best = costMap[p.id]
        return {
          name: p.item_name, part_number: p.part_number || null,
          manufacturer: p.manufacturer || null, category: p.category || null,
          description: p.description || null,
          msrp: p.msrp != null ? `$${Number(p.msrp).toFixed(2)}` : null,
          your_cost: best ? `$${Number(best.cost).toFixed(2)}` : null,
          vendor: best?.vendor || null,
          spec_sheet_url: typeof p.spec_sheet_url === "string" && /^https?:\/\//i.test(p.spec_sheet_url) ? p.spec_sheet_url : null,
          source: "library",
        }
      })

      // 3. Enabled manufacturer catalogs (pricebooks)
      const enabledSlugs: string[] = orgRow?.enabled_catalogs || []
      const catalogDiscounts: Record<string, number> = orgRow?.catalog_discounts || {}
      let catResults: any[] = []

      if (enabledSlugs.length > 0 && (q || input.manufacturer || input.category)) {
        let catQuery = supabase.from("catalog_products")
          .select("catalog_slug, catalog_label, manufacturer, part_number, model_name, msrp, category, description")
          .in("catalog_slug", enabledSlugs).eq("active", true).limit(50)
        if (q) catQuery = catQuery.or(`model_name.ilike.${q},part_number.ilike.${q},manufacturer.ilike.${q},description.ilike.${q}`)
        if (input.category) catQuery = catQuery.ilike("category", `%${input.category}%`)
        if (input.manufacturer) catQuery = catQuery.ilike("manufacturer", `%${input.manufacturer}%`)
        const { data: catProducts } = await catQuery

        catResults = (catProducts || []).map((p: any) => {
          const discountPct = catalogDiscounts[p.catalog_slug] || 0
          const yourCost = (discountPct > 0 && p.msrp != null)
            ? p.msrp * (1 - discountPct / 100)
            : null
          return {
            name: p.model_name || p.part_number,
            part_number: p.part_number || null,
            manufacturer: p.manufacturer || null,
            category: p.category || null,
            description: p.description || null,
            msrp: p.msrp != null ? `$${Number(p.msrp).toFixed(2)}` : null,
            your_cost: yourCost != null ? `$${Number(yourCost).toFixed(2)}` : null,
            vendor: p.manufacturer || null,
            source: `catalog: ${p.catalog_label || p.catalog_slug}`,
          }
        })
      }

      // 4. A manufacturer's own catalog (Catalog page): their products and price levels
      let ownResults: any[] = []
      let ownTiers: any[] = []
      if (orgRow?.org_type === "manufacturer") {
        const safe = input.query ? `%${String(input.query).replace(/[,()]/g, " ")}%` : null
        let ownQuery = supabase.from("products")
          .select("*")
          .eq("org_id", orgId).eq("active", true).order("name").limit(50)
        if (safe) ownQuery = ownQuery.or(`name.ilike.${safe},part_number.ilike.${safe},description.ilike.${safe},category.ilike.${safe}`)
        if (input.category) ownQuery = ownQuery.ilike("category", `%${input.category}%`)
        const [{ data: own }, tiersRes] = await Promise.all([
          ownQuery,
          supabase.from("pricing_tiers").select("id, name, default_discount_percent, category_discounts").eq("org_id", orgId).order("sort_order"),
        ])
        ownTiers = tiersRes.error ? [] : (tiersRes.data || [])
        const money = (v: any) => v != null ? `$${Number(v).toFixed(2)}` : null
        ownResults = (own || []).map((p: any) => {
          const markup = Number(p.default_markup_percent) || 35
          const cost = Number(p.your_cost) || 0
          const msrp = Number(p.msrp) || 0
          // Partner tier prices: MSRP less the tier's discount (per category where set); MSRP-only products aren't discounted
          const tier_prices: Record<string, string> = {}
          if (msrp > 0) for (const t of ownTiers) {
            const pct = p.discountable === false ? 0 : tierDiscount(t, p.category)
            tier_prices[t.name] = `${money(msrp * (1 - pct / 100))} (${pct}% off MSRP)`
          }
          return {
            name: p.name, part_number: p.part_number || null,
            manufacturer: orgRow?.name || null, category: p.category || null,
            description: p.description || null, unit: p.unit || null,
            msrp: money(p.msrp),
            your_cost: money(p.your_cost),
            markup_percent: markup,
            customer_price: cost > 0 ? money(cost * (1 + markup / 100)) : null,
            ...(ownTiers.length ? { tier_prices, discountable: p.discountable !== false } : {}),
            spec_sheet_url: typeof p.spec_sheet_url === "string" && /^https?:\/\//i.test(p.spec_sheet_url) ? p.spec_sheet_url : null,
            source: "own catalog",
          }
        })
      }

      const all = [...ownResults, ...libResults, ...catResults]
      return {
        total: all.length,
        ...(ownResults.length ? { pricing_note: ownTiers.length
          ? "Items with source 'own catalog' are this company's own products, sold to partners at tier prices. When quoting a partner, use the price for that partner's tier from tier_prices (a client's pricing_tier_id matches an id in partner_tiers) and your_cost as the cost. If the partner has no tier, use MSRP."
          : "Items with source 'own catalog' are this company's own products. When adding them to a proposal, use your_cost as the cost and customer_price as the price (cost plus the product's default markup, the same as the app), unless the user asks for MSRP pricing." } : {}),
        ...(ownTiers.length ? { partner_tiers: ownTiers.map((t: any) => ({ id: t.id, name: t.name, default_discount_percent: t.default_discount_percent, category_discounts: t.category_discounts || {} })) } : {}),
        products: all,
      }
    }

    case "get_inventory": {
      const { data: allWarehouses } = await supabase.from("warehouses").select("id, name").eq("org_id", orgId)
      const warehouseMap: Record<string, string> = {}
      let warehouseFilterId: string | null = null
      for (const w of (allWarehouses || [])) warehouseMap[w.id] = w.name
      if (input.warehouse) {
        const match = (allWarehouses || []).find((w: any) => w.name.toLowerCase().includes(input.warehouse.toLowerCase()))
        if (match) warehouseFilterId = match.id
      }
      let query = supabase.from("inventory_items")
        .select("part_number, description, qty_on_hand, qty_reserved, min_stock_level, warehouse_id")
        .eq("org_id", orgId).order("description").limit(50)
      if (input.query) {
        const q = `%${input.query}%`
        query = query.or(`description.ilike.${q},part_number.ilike.${q}`)
      }
      if (warehouseFilterId) query = query.eq("warehouse_id", warehouseFilterId)
      const { data: items } = await query
      let results = (items || []).map((i: any) => ({
        part_number: i.part_number || null, description: i.description,
        on_hand: i.qty_on_hand ?? 0, reserved: i.qty_reserved ?? 0,
        available: (i.qty_on_hand ?? 0) - (i.qty_reserved ?? 0),
        min_stock_level: i.min_stock_level ?? null,
        warehouse: i.warehouse_id ? (warehouseMap[i.warehouse_id] || null) : null,
      }))
      if (input.filter === "out_of_stock") results = results.filter((i: any) => i.on_hand <= 0)
      else if (input.filter === "low_stock") results = results.filter((i: any) => i.min_stock_level != null && i.on_hand <= i.min_stock_level && i.on_hand > 0)
      return { total_items: results.length, items: results }
    }

    case "get_recent_activity": {
      const limit = Math.min(input.limit || 5, 10)
      if (input.type === "clients") {
        const { data } = await supabase.from("clients").select("id, company, client_name, email, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        return { results: data || [] }
      }
      if (input.type === "proposals") {
        let q = supabase.from("proposals").select("id, proposal_name, company, status, proposal_value, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        if (!input.include_all) q = q.not("status", "in", '("Won","Lost")')
        const { data } = await q
        return { results: data || [] }
      }
      if (input.type === "tickets") {
        let q = supabase.from("service_tickets").select("id, title, status, priority, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        if (!input.include_all) q = q.neq("status", "closed")
        const { data } = await q
        return { results: data || [] }
      }
      return { results: [] }
    }

    case "create_invoice": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      let proposalId: string | null = null
      if (input.proposal_name) {
        const { data: pr } = await supabase.from("proposals").select("id")
          .eq("org_id", orgId).eq("client_id", client.id)
          .ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposalId = pr?.id || null
      }
      const { data: orgData } = await supabase.from("organizations").select("invoice_counter").eq("id", orgId).single()
      const counter = (orgData?.invoice_counter || 1000) + 1
      await supabase.from("organizations").update({ invoice_counter: counter }).eq("id", orgId)
      const today = new Date().toISOString().split("T")[0]
      const dueDate = new Date(Date.now() + (input.due_days ?? 30) * 86400000).toISOString().split("T")[0]
      const { data: inv, error } = await supabase.from("invoices").insert({
        org_id: orgId, client_id: client.id, proposal_id: proposalId,
        invoice_number: `INV-${counter}`, status: "Draft",
        issued_date: today, due_date: dueDate,
        subtotal: input.amount, tax_percent: 0, tax_amount: 0,
        total: input.amount, amount_paid: 0, balance_due: input.amount,
        description: input.description || `Invoice for ${client.company}`,
      }).select("id, invoice_number").single()
      if (error) return { error: error.message }
      return { success: true, id: inv.id, invoice_number: inv.invoice_number, amount: input.amount, due_date: dueDate, action: "created_invoice" }
    }

    case "get_reports": {
      const periodDays = input.period_days ?? 90
      const since = new Date(Date.now() - periodDays * 86400000).toISOString().split("T")[0]
      if (input.type === "revenue_by_rep") {
        const { data: proposals } = await supabase.from("proposals")
          .select("rep_name, proposal_value, status").eq("org_id", orgId).gte("created_at", since)
        const repMap: Record<string, { won: number; active: number; count: number }> = {}
        for (const p of (proposals || [])) {
          const rep = p.rep_name || "Unassigned"
          if (!repMap[rep]) repMap[rep] = { won: 0, active: 0, count: 0 }
          repMap[rep].count++
          if (p.status === "Won") repMap[rep].won += p.proposal_value || 0
          else if (p.status !== "Lost") repMap[rep].active += p.proposal_value || 0
        }
        return { period_days: periodDays, by_rep: Object.entries(repMap).map(([rep, d]) => ({ rep, ...d })).sort((a, b) => b.won - a.won) }
      }
      if (input.type === "win_rate") {
        const { data: proposals } = await supabase.from("proposals")
          .select("status, proposal_value").eq("org_id", orgId).gte("created_at", since)
        const total = (proposals || []).length
        const won = (proposals || []).filter(p => p.status === "Won").length
        const lost = (proposals || []).filter(p => p.status === "Lost").length
        const wonValue = (proposals || []).filter(p => p.status === "Won").reduce((s, p) => s + (p.proposal_value || 0), 0)
        return { period_days: periodDays, total, won, lost, open: total - won - lost, win_rate_pct: total > 0 ? Math.round((won / (won + lost || 1)) * 100) : 0, won_value: wonValue }
      }
      if (input.type === "pipeline_value") {
        const { data: proposals } = await supabase.from("proposals")
          .select("proposal_value, pipeline_stages(name)").eq("org_id", orgId).not("status", "in", '("Won","Lost")')
        const total = (proposals || []).reduce((s, p) => s + (p.proposal_value || 0), 0)
        const byStage: Record<string, number> = {}
        for (const p of (proposals || [])) {
          const stage = (p.pipeline_stages as any)?.name || "Unknown"
          byStage[stage] = (byStage[stage] || 0) + (p.proposal_value || 0)
        }
        return { total_pipeline: total, by_stage: byStage }
      }
      if (input.type === "top_clients") {
        const { data: proposals } = await supabase.from("proposals")
          .select("company, proposal_value, status").eq("org_id", orgId).gte("created_at", since)
        const clientMap: Record<string, { won: number; total: number }> = {}
        for (const p of (proposals || [])) {
          const co = p.company || "Unknown"
          if (!clientMap[co]) clientMap[co] = { won: 0, total: 0 }
          clientMap[co].total += p.proposal_value || 0
          if (p.status === "Won") clientMap[co].won += p.proposal_value || 0
        }
        return { period_days: periodDays, top_clients: Object.entries(clientMap).map(([company, d]) => ({ company, ...d })).sort((a, b) => b.won - a.won).slice(0, 10) }
      }
      return { error: "Unknown report type." }
    }

    case "get_proposal_sow": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, scope_of_work")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
        if (proposal) {
          const { data: full } = await supabase.from("proposals").select("id, proposal_name, company, scope_of_work").eq("id", proposal.id).single()
          if (full) proposal = full
        }
      }
      if (!proposal) return { error: "No matching proposal found." }
      return {
        proposal: proposal.proposal_name,
        company: proposal.company,
        scope_of_work: proposal.scope_of_work || null,
        has_sow: !!proposal.scope_of_work,
      }
    }

    case "update_proposal_sow": {
      if (!input.confirmed) return { error: "User confirmation required before writing a scope of work. Ask the user what they want the SOW to say, or confirm they want you to draft one." }
      if (!input.content) return { error: "content is required." }
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, scope_of_work")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
        if (proposal) {
          const { data: full } = await supabase.from("proposals").select("id, proposal_name, company, scope_of_work").eq("id", proposal.id).single()
          if (full) proposal = full
        }
      }
      if (!proposal) return { error: "No matching proposal found." }

      const newSow = input.mode === 'append' && proposal.scope_of_work
        ? `${proposal.scope_of_work}\n\n${input.content}`
        : input.content

      const { error } = await supabase.from("proposals").update({ scope_of_work: newSow }).eq("id", proposal.id)
      if (error) return { error: error.message }
      return {
        success: true,
        proposal: proposal.proposal_name,
        company: proposal.company,
        mode: input.mode || 'replace',
        action: "updated_proposal_sow",
      }
    }

    case "get_drawing_analysis": {
      let proposal: any = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        proposal = await findProposalByCompany(supabase, orgId, input.company)
      }
      if (!proposal) return { error: "No matching proposal found." }

      const { data: sheets } = await supabase.from("drawing_sheets")
        .select("id, name, ai_summary")
        .eq("proposal_id", proposal.id)
        .not("ai_summary", "is", null)
        .order("sort_order", { ascending: true })
        .limit(10)

      if (!sheets || sheets.length === 0) {
        return { proposal: proposal.proposal_name, company: proposal.company, analyzed: false, message: "No drawing analysis found for this proposal." }
      }

      return {
        proposal: proposal.proposal_name,
        company: proposal.company,
        analyzed: true,
        sheets: sheets.map(s => ({
          sheet: s.name,
          analyzed_at: s.ai_summary?.analyzedAt || null,
          file_name: s.ai_summary?.fileName || null,
          items: (s.ai_summary?.items || []).map((i: any) => ({
            name: i.item_name, category: i.category || null,
            quantity: i.quantity, notes: i.notes || null,
          })),
        })),
      }
    }

    default:
      return { error: `Unknown tool: ${name}` }
  }
}

// ─── MCP server ───────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS })

  const urlPath = new URL(req.url).pathname
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)

  // ─── Protected resource metadata (RFC 9728) — no auth ────────────────────
  // Tells MCP clients which authorization server protects this endpoint.
  if (req.method === "GET" && urlPath.includes("/.well-known/oauth-protected-resource")) {
    return Response.json({
      resource: MCP_BASE_URL,
      authorization_servers: [AUTH_ISSUER],
      scopes_supported: ["agent:mcp"],
      bearer_methods_supported: ["header"],
      resource_name: "ForgePt",
      resource_documentation: "https://goforgept.com/ai.html",
    }, { headers: { ...CORS, "Cache-Control": "no-cache" } })
  }

  // ─── OAuth discovery (RFC 8414) — no auth ────────────────────────────────
  if (req.method === "GET" && urlPath.includes("/.well-known/oauth-authorization-server")) {
    return Response.json({
      issuer: AUTH_ISSUER,
      authorization_endpoint: `${APP_URL}/oauth/authorize`,
      token_endpoint: `${MCP_BASE_URL}/oauth/token`,
      registration_endpoint: `${MCP_BASE_URL}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["agent:mcp"],
    }, { headers: { ...CORS, "Cache-Control": "no-cache" } })
  }

  // ─── OAuth client check for the consent page — no auth ───────────────────
  // Returns the app's name and whether redirect_uri is one it registered.
  // Runs server-side so it doesn't depend on oauth_clients RLS; never returns the registered list.
  if (req.method === "GET" && urlPath.includes("/oauth/client")) {
    const q = new URL(req.url).searchParams
    const clientId = q.get("client_id") || ""
    const redirectUri = q.get("redirect_uri") || ""
    const { data: row } = await sb.from("oauth_clients").select("client_name, redirect_uris").eq("client_id", clientId).maybeSingle()
    let registered: string[] = []
    const raw = row?.redirect_uris
    if (Array.isArray(raw)) registered = raw
    else if (typeof raw === "string") { try { const j = JSON.parse(raw); registered = Array.isArray(j) ? j : [raw] } catch { registered = [raw] } }
    // Loopback apps (local tools) may switch between localhost and 127.0.0.1 (RFC 8252 §7.3)
    const loop = (u: string) => { try { const x = new URL(u); if (["localhost", "127.0.0.1", "[::1]"].includes(x.hostname)) x.hostname = "localhost"; return x.toString() } catch { return u } }
    const ok = !!row && registered.some(r => r === redirectUri || loop(r) === loop(redirectUri))
    return Response.json({ found: !!row, client_name: row?.client_name || null, redirect_ok: ok }, { headers: { ...CORS, "Cache-Control": "no-store" } })
  }

  // ─── OAuth dynamic client registration (RFC 7591) — no auth ──────────────
  if (req.method === "POST" && urlPath.includes("/oauth/register")) {
    let body: any
    try { body = await req.json() } catch {
      return Response.json({ error: "invalid_request" }, { status: 400, headers: CORS })
    }
    // Redirect addresses must be real URLs and never a code-running scheme (javascript:, data:…),
    // or the approval page could be made to run script on app.goforgept.com.
    const blocked = ["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"]
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : []
    const uriOk = (u: unknown) => {
      if (typeof u !== "string" || u.length > 2000) return false
      try { return !blocked.includes(new URL(u).protocol.toLowerCase()) } catch { return false }
    }
    if (!uris.length || uris.length > 10 || !uris.every(uriOk)) {
      return Response.json({ error: "invalid_redirect_uri" }, { status: 400, headers: CORS })
    }
    const clientName = typeof body.client_name === "string" ? body.client_name.slice(0, 100) : "AI Assistant"
    const clientId = crypto.randomUUID()
    const { error } = await sb.from("oauth_clients").insert({
      client_id: clientId,
      client_name: clientName || "AI Assistant",
      redirect_uris: uris,
    })
    if (error) return Response.json({ error: "server_error" }, { status: 500, headers: CORS })
    return Response.json({
      client_id: clientId,
      client_name: clientName || "AI Assistant",
      redirect_uris: uris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }, { status: 201, headers: CORS })
  }

  // ─── OAuth token exchange — no auth ──────────────────────────────────────
  if (req.method === "POST" && urlPath.includes("/oauth/token")) {
    let params: URLSearchParams
    try { params = new URLSearchParams(await req.text()) } catch {
      return Response.json({ error: "invalid_request" }, { status: 400, headers: CORS })
    }

    const code         = params.get("code")
    const clientId     = params.get("client_id")
    const codeVerifier = params.get("code_verifier")

    if (!code || !clientId || !codeVerifier) {
      return Response.json({ error: "invalid_request", error_description: "Missing required parameters" }, { status: 400, headers: CORS })
    }

    const { data: codeRow } = await sb
      .from("oauth_codes")
      .select("*")
      .eq("code", code)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle()

    if (!codeRow) return Response.json({ error: "invalid_grant", error_description: "Code not found or expired" }, { status: 400, headers: CORS })
    if (codeRow.client_id !== clientId) return Response.json({ error: "invalid_client" }, { status: 400, headers: CORS })
    const redirectUri = params.get("redirect_uri")
    if (codeRow.redirect_uri && redirectUri && redirectUri !== codeRow.redirect_uri) {
      return Response.json({ error: "invalid_grant", error_description: "redirect_uri does not match" }, { status: 400, headers: CORS })
    }

    // PKCE S256 verification
    const computedChallenge = await sha256base64url(codeVerifier)
    if (computedChallenge !== codeRow.code_challenge) {
      return Response.json({ error: "invalid_grant", error_description: "PKCE verification failed" }, { status: 400, headers: CORS })
    }

    // Create the API key, named after the connecting app so it's recognizable in Settings
    const { data: clientRow } = await sb.from("oauth_clients").select("client_name").eq("client_id", clientId).maybeSingle()
    const appName = String(clientRow?.client_name || "AI assistant").slice(0, 60)
    const rawKey = generateApiKey()
    const keyHash = await sha256hex(rawKey)
    const keyPrefix = rawKey.slice(0, 12)

    const { error: keyErr } = await sb.from("api_keys").insert({
      org_id:     codeRow.org_id,
      user_id:    codeRow.user_id,
      name:       `${appName} (MCP)`,
      key_prefix: keyPrefix,
      key_hash:   keyHash,
      scopes:     ["agent:mcp"],
      is_active:  true,
    })
    if (keyErr) return Response.json({ error: "server_error" }, { status: 500, headers: CORS })

    await sb.from("oauth_codes").update({ used_at: new Date().toISOString() }).eq("id", codeRow.id)

    return Response.json({
      access_token: rawKey,
      token_type:   "bearer",
      scope:        (codeRow.scope || ["agent:mcp"]).join(" "),
    }, { headers: CORS })
  }

  // ─── MCP JSON-RPC — auth required ────────────────────────────────────────
  const authHeader = req.headers.get("Authorization") || ""
  const rawKey = authHeader.replace(/^Bearer\s+/i, "").trim()
  if (!rawKey) {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Missing API key" } }),
      {
        status: 401,
        headers: {
          ...CORS,
          "Content-Type": "application/json",
          "WWW-Authenticate": WWW_AUTH,
          "Link": `<${AUTH_ISSUER}/.well-known/oauth-authorization-server>; rel="oauth-authorization-server"`,
        },
      }
    )
  }

  const keyHash = await sha256hex(rawKey)

  const { data: keyRow } = await sb
    .from("api_keys")
    .select("id, org_id, user_id, scopes, is_active")
    .eq("key_hash", keyHash)
    .maybeSingle()

  if (!keyRow?.is_active) {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or revoked API key" } }), { status: 401, headers: { ...CORS, "Content-Type": "application/json", "WWW-Authenticate": WWW_AUTH } })
  }
  if (!keyRow.scopes?.includes("agent:mcp")) {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32003, message: "Key does not have agent:mcp scope. Generate a new key with the AI Agent scope in ForgePt Settings." } }), { status: 403, headers: { ...CORS, "Content-Type": "application/json" } })
  }

  // Streamable HTTP: this server answers each POST directly and keeps no sessions or event stream
  if (req.method === "GET" || req.method === "DELETE") {
    return new Response(null, { status: 405, headers: { ...CORS, "Allow": "POST, OPTIONS" } })
  }

  const orgId: string  = keyRow.org_id
  const userId: string | null = keyRow.user_id || null

  // Designer-only companies don't get the AI connector (it can create proposals and quotes)
  const { data: keyOrg } = await sb.from("organizations").select("feature_designer_only").eq("id", orgId).maybeSingle()
  if (keyOrg?.feature_designer_only) {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32003, message: "The AI connector isn't included in the ForgePt Designer plan. Upgrade to the full suite to use it." } }), { status: 403, headers: { ...CORS, "Content-Type": "application/json" } })
  }

  sb.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", keyRow.id)

  let body: any
  try { body = await req.json() } catch {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } })
  }

  const { method, params, id } = body

  const ok = (result: any) => new Response(
    JSON.stringify({ jsonrpc: "2.0", id, result }),
    { headers: { ...CORS, "Content-Type": "application/json" } }
  )

  if (method?.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: CORS })
  }

  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "ForgePt", version: "1.1.0" },
        instructions: "ForgePt is a CRM, proposal and field-service platform for security and low-voltage integrators. Search before creating clients to avoid duplicates. Use list_tags before creating new tags.",
      })
    }

    case "ping":
      return ok({})

    case "tools/list":
      return ok({ tools: TOOLS })

    case "tools/call": {
      const toolName: string = params?.name
      const toolInput: any   = params?.arguments || {}
      if (!toolName) return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: "Missing tool name" } }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } })
      const result = await executeTool(toolName, toolInput, sb, orgId, userId)
      return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }] })
    }

    default:
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }), { status: 404, headers: { ...CORS, "Content-Type": "application/json" } })
  }
})
