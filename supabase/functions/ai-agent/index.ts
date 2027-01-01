import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { ensureOrderForWon, isManufacturerOrg } from "../_shared/wonOrder.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { validateUser, corsHeaders } from "../_shared/auth.ts"
import { checkAndIncrementAIUsage } from "../_shared/ai-usage.ts"
import { normalizeLinkedIn, updateContact, listTags, tagRecord, tagNamesFor, clientIdsWithTag, proposalIdsWithTag, TAG_TOOL_SCHEMAS } from "../_shared/crm.ts"

const TOOLS = [
  {
    name: "create_client",
    description: "Create a new client/company in ForgePt",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name" },
        client_name: { type: "string", description: "Contact person's name" },
        email: { type: "string", description: "Email address" },
        phone: { type: "string", description: "Phone number" },
        address: { type: "string", description: "Street address" },
        city: { type: "string", description: "City" },
        state: { type: "string", description: "State" },
        zip: { type: "string", description: "Zip code" },
        website: { type: "string", description: "Website URL" },
        industry: { type: "string", description: "Industry or vertical" },
        notes: { type: "string", description: "Internal notes about the client" },
        linkedin_url: { type: "string", description: "Company LinkedIn page, e.g. linkedin.com/company/acme" },
      },
      required: ["company"],
    },
  },
  {
    name: "search_clients",
    description: "Search for clients by name, company, or email, optionally limited to clients with a tag",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term" },
        tag: { type: "string", description: "Only clients with this tag (tag name, case-insensitive)" },
      },
      required: [],
    },
  },
  ...Object.entries(TAG_TOOL_SCHEMAS).map(([name, t]) => ({ name, description: t.description, input_schema: t.schema })),
  {
    name: "create_service_ticket",
    description: "Create a new service ticket",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Ticket title/subject" },
        description: { type: "string", description: "Description of the issue" },
        client_name: { type: "string", description: "Client or company name" },
        priority: { type: "string", enum: ["low", "normal", "high", "urgent"], description: "Priority level" },
      },
      required: ["title"],
    },
  },
  {
    name: "create_task",
    description: "Create a CRM task or follow-up",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Task title" },
        due_date: { type: "string", description: "Due date in YYYY-MM-DD format" },
        client_name: { type: "string", description: "Client to associate this task with" },
      },
      required: ["title"],
    },
  },
  {
    name: "get_pipeline_summary",
    description: "Get a summary of the current sales pipeline — counts and values by stage",
    input_schema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    name: "create_proposal",
    description: "Create a new proposal shell (name and client only — user will fill in details)",
    input_schema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Name/title of the proposal" },
        company: { type: "string", description: "Client company name" },
        client_name: { type: "string", description: "Client contact name" },
        client_email: { type: "string", description: "Client email address" },
        proposal_value: { type: "number", description: "Estimated value in dollars" },
      },
      required: ["proposal_name"],
    },
  },
  {
    name: "create_contact",
    description: "Add a contact person to an existing client account. Use this when adding a new person to a company that already exists — do NOT use create_client. Inserts into the contacts tab.",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name to find the client account" },
        full_name: { type: "string", description: "Contact person's full name" },
        email: { type: "string", description: "Contact email address" },
        phone: { type: "string", description: "Contact phone number" },
        title: { type: "string", description: "Job title or role" },
        is_primary: { type: "boolean", description: "Set as primary contact (default false)" },
        linkedin_url: { type: "string", description: "Person's LinkedIn profile, e.g. linkedin.com/in/jane-smith" },
      },
      required: ["company", "full_name"],
    },
  },
  {
    name: "update_client",
    description: "Update fields on an existing client account (address, phone, email, website, industry, notes). Only updates fields you provide — leave others blank to keep them unchanged.",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name to find the client" },
        email: { type: "string", description: "New email address" },
        phone: { type: "string", description: "New phone number" },
        address: { type: "string", description: "New street address" },
        city: { type: "string", description: "New city" },
        state: { type: "string", description: "New state" },
        zip: { type: "string", description: "New zip code" },
        website: { type: "string", description: "New website URL" },
        industry: { type: "string", description: "New industry" },
        notes: { type: "string", description: "New internal notes (replaces existing notes)" },
        linkedin_url: { type: "string", description: "Company LinkedIn page; empty string clears it" },
      },
      required: ["company"],
    },
  },
  {
    name: "search_proposals",
    description: "Search or look up proposals by client name, proposal name, or status",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term — company name, proposal name, or rep name" },
        status: { type: "string", description: "Filter by status: Draft, Sent, Won, Lost, etc." },
        tag: { type: "string", description: "Only proposals with this tag, on the proposal itself or on its client" },
      },
      required: [],
    },
  },
  {
    name: "get_client_overview",
    description: "Get a full snapshot of a client — their open proposals, open service tickets, and pending tasks all in one view",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name to look up" },
      },
      required: ["company"],
    },
  },
  {
    name: "update_client_poc",
    description: "Update the main point of contact (POC) name on a client account. ALWAYS call search_clients first to find the client and check the current POC. Then show the user the current POC and ask for confirmation before calling this tool. Never call this without user confirmation.",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Company name to find the client" },
        new_poc_name: { type: "string", description: "New main POC full name to set" },
        confirmed: { type: "boolean", description: "Must be true — user has explicitly confirmed they want to overwrite the existing POC" },
      },
      required: ["company", "new_poc_name", "confirmed"],
    },
  },
  {
    name: "log_activity",
    description: "Log a call, email, meeting, or note against a client or proposal. Use this when the user mentions they spoke with someone, had a meeting, sent an email, or wants to record a note. Optionally creates a follow-up task.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["call", "email", "meeting", "note"], description: "Type of activity" },
        title: { type: "string", description: "Short summary — e.g. 'Called Marcus, no answer'" },
        body: { type: "string", description: "Longer notes — what was discussed, objections, next steps" },
        outcome: { type: "string", enum: ["connected", "voicemail", "no_answer", "held", "no_show"], description: "Optional. Calls: connected, voicemail or no_answer. Meetings: held or no_show." },
        company: { type: "string", description: "Client company name to associate this activity with" },
        proposal_name: { type: "string", description: "Proposal name to link this activity to (optional)" },
        follow_up_date: { type: "string", description: "If a follow-up task should be created, the due date in YYYY-MM-DD format" },
      },
      required: ["type", "title"],
    },
  },
  {
    name: "get_deal_summary",
    description: "Get a full summary of where a deal stands — proposal details, recent activity, open tasks — and provide a recommendation on how to move it forward",
    input_schema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Proposal name to summarize" },
        company: { type: "string", description: "Client company name (used if proposal name is not known)" },
      },
      required: [],
    },
  },
  {
    name: "get_recent_activity",
    description: "Get recent clients, proposals, or service tickets",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["clients", "proposals", "tickets"], description: "What to fetch" },
        limit: { type: "number", description: "How many to return (max 10)" },
      },
      required: ["type"],
    },
  },
  {
    name: "search_products",
    description: "Search the org's product library by name, part number, manufacturer, or category. Returns matching products with pricing.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term — product name, part number, or manufacturer" },
        category: { type: "string", description: "Filter by category (optional)" },
        manufacturer: { type: "string", description: "Filter by manufacturer (optional)" },
      },
      required: [],
    },
  },
  {
    name: "get_inventory",
    description: "Look up inventory stock levels. Can search by part number or description, filter by low/out-of-stock, or return everything.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term — part number or description (optional)" },
        filter: { type: "string", enum: ["all", "low_stock", "out_of_stock"], description: "Filter results (default: all)" },
        warehouse: { type: "string", description: "Filter by warehouse name (optional)" },
      },
      required: [],
    },
  },
  {
    name: "update_proposal_status",
    description: "Mark a proposal as Won or Lost. When marking Won, a job is automatically created. Always search for the proposal first to confirm which one the user means.",
    input_schema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Name of the proposal to update" },
        company: { type: "string", description: "Client company name (used if proposal name is not known)" },
        status: { type: "string", enum: ["Won", "Lost"], description: "New status" },
        confirmed: { type: "boolean", description: "Must be true — user has confirmed they want to mark it Won or Lost" },
      },
      required: ["status", "confirmed"],
    },
  },
  {
    name: "update_proposal",
    description: "Update a proposal's pipeline stage, close date, or estimated value.",
    input_schema: {
      type: "object",
      properties: {
        proposal_name: { type: "string", description: "Name of the proposal to update" },
        company: { type: "string", description: "Client company name (used if proposal name is not known)" },
        stage_name: { type: "string", description: "Pipeline stage name to move the proposal to (optional)" },
        close_date: { type: "string", description: "New close/target date in YYYY-MM-DD format (optional)" },
        proposal_value: { type: "number", description: "New estimated value in dollars (optional)" },
      },
      required: [],
    },
  },
  {
    name: "create_invoice",
    description: "Create a draft invoice for a client, optionally linked to a proposal.",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Client company name" },
        proposal_name: { type: "string", description: "Proposal to link the invoice to (optional)" },
        amount: { type: "number", description: "Invoice total amount in dollars" },
        due_days: { type: "number", description: "Number of days until due (default 30)" },
        description: { type: "string", description: "Invoice description or memo" },
      },
      required: ["company", "amount"],
    },
  },
  {
    name: "schedule_meeting",
    description: "Schedule a meeting with a client. Stores it as a task with a meeting type so it appears in the client's Meetings tab.",
    input_schema: {
      type: "object",
      properties: {
        company: { type: "string", description: "Client company name" },
        title: { type: "string", description: "Meeting subject/title" },
        date: { type: "string", description: "Meeting date in YYYY-MM-DD format" },
        time: { type: "string", description: "Meeting start time in HH:MM (24h) format (optional)" },
        duration_minutes: { type: "number", description: "Duration in minutes (default 60)" },
        meeting_type: { type: "string", enum: ["Sales Call", "Demo", "Follow-up", "Site Visit", "Kickoff", "Check-in", "Other"], description: "Type of meeting (default: Sales Call)" },
        is_virtual: { type: "boolean", description: "Is this a virtual/video meeting? (default false)" },
        notes: { type: "string", description: "Meeting notes or agenda (optional)" },
      },
      required: ["company", "title", "date"],
    },
  },
  {
    name: "get_reports",
    description: "Pull revenue, pipeline, or win-rate reports. Can report by rep, by time period, or overall.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["revenue_by_rep", "win_rate", "pipeline_value", "top_clients"], description: "Report type" },
        period_days: { type: "number", description: "Number of days to look back (default 90). Use 30 for last month, 365 for last year." },
      },
      required: ["type"],
    },
  },
]

const DEFAULT_ALL_WRITE: Record<string, string> = {
  dashboard: 'write', proposals: 'write', clients: 'write', pipeline: 'write',
  tasks: 'write', jobs: 'write', serviceTickets: 'write', dispatch: 'write',
  invoices: 'write', purchaseOrders: 'write', inventory: 'write', contracts: 'write',
  vendors: 'write', productLibrary: 'write', reports: 'write', settings: 'write',
}
const TECH_DEFAULT: Record<string, string> = {
  dashboard: 'none', proposals: 'none', clients: 'none', pipeline: 'none',
  tasks: 'read', jobs: 'write', serviceTickets: 'write', dispatch: 'read',
  invoices: 'none', purchaseOrders: 'none', inventory: 'read', contracts: 'none',
  vendors: 'none', productLibrary: 'none', reports: 'none', settings: 'write',
}

function buildPerms(orgRole: any, overrides: any, isAdmin: boolean): Record<string, string> {
  if (isAdmin || !orgRole) return { ...DEFAULT_ALL_WRITE }
  if (orgRole.is_admin) return { ...DEFAULT_ALL_WRITE }
  const isTech = orgRole.base_role === 'technician'
  return { ...(isTech ? TECH_DEFAULT : DEFAULT_ALL_WRITE), ...(orgRole.permissions || {}), ...(overrides || {}) }
}

// Tool → required permission area and minimum level
const TOOL_PERMS: Record<string, { area: string; write?: boolean }> = {
  create_client:          { area: 'clients',        write: true },
  search_clients:         { area: 'clients' },
  create_service_ticket:  { area: 'serviceTickets', write: true },
  create_task:            { area: 'tasks',          write: true },
  create_proposal:        { area: 'proposals',      write: true },
  create_contact:         { area: 'clients',        write: true },
  update_client_poc:      { area: 'clients',        write: true },
  update_client:          { area: 'clients',        write: true },
  search_proposals:       { area: 'proposals' },
  get_client_overview:    { area: 'clients' },
  log_activity:           { area: 'clients',        write: true },
  get_deal_summary:       { area: 'proposals' },
  get_pipeline_summary:   { area: 'pipeline' },
  get_recent_activity:    { area: 'dashboard' },
  get_inventory:          { area: 'inventory' },
  search_products:        { area: 'productLibrary' },
  update_proposal_status: { area: 'proposals',      write: true },
  update_proposal:        { area: 'proposals',      write: true },
  create_invoice:         { area: 'invoices',       write: true },
  schedule_meeting:       { area: 'clients',        write: true },
  get_reports:            { area: 'reports' },
  list_tags:              { area: 'clients' },
  update_contact:         { area: 'clients',        write: true },
  // tag_record: checked per entity in its case
}

/** A manufacturer partner tier's % off MSRP for a product category (category override, else the tier default). */
function tierDiscount(tier: any, category: string | null): number {
  const cats = tier?.category_discounts || {}
  const key = Object.keys(cats).find(k => k.trim().toLowerCase() === (category || '').trim().toLowerCase())
  const pct = key != null && Number.isFinite(Number(cats[key])) ? Number(cats[key]) : (Number(tier?.default_discount_percent) || 0)
  return Math.min(100, Math.max(0, pct))
}

const OUTCOMES_BY_TYPE: Record<string, string[]> = { call: ["connected", "voicemail", "no_answer"], meeting: ["held", "no_show"] }
const validOutcome = (type: string, outcome: unknown) =>
  typeof outcome === "string" && (OUTCOMES_BY_TYPE[type] || []).includes(outcome) ? outcome : null

async function executeTool(name: string, input: any, supabase: any, orgId: string, userId: string, perms: Record<string, string>) {
  // Permission gate
  const rule = TOOL_PERMS[name]
  if (rule) {
    const level = perms[rule.area] || 'write'
    if (level === 'none') return { error: `You don't have access to ${rule.area}.` }
    if (rule.write && level !== 'write') return { error: `You don't have permission to create/edit ${rule.area}.` }
  }
  switch (name) {
    case "create_client": {
      const li = normalizeLinkedIn(input.linkedin_url)
      if ("error" in li) return { error: li.error }
      const { data, error } = await supabase.from("clients").insert({
        org_id: orgId,
        company: input.company,
        client_name: input.client_name || null,
        email: input.email || null,
        phone: input.phone || null,
        address: input.address || null,
        city: input.city || null,
        state: input.state || null,
        zip: input.zip || null,
        website: input.website || null,
        industry: input.industry || null,
        notes: input.notes || null,
        linkedin_url: li.url,
      }).select("id, company").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, company: data.company, action: "created_client" }
    }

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
      const area = input.entity === "proposal" ? "proposals" : "clients"
      if ((perms[area] || "write") !== "write") return { error: `You don't have permission to edit ${area}.` }
      return await tagRecord(supabase, orgId, userId, input)
    }

    case "update_contact": {
      return await updateContact(supabase, orgId, input)
    }

    case "create_service_ticket": {
      // Find client_id if client_name provided
      let clientId = null
      if (input.client_name) {
        const { data: cl } = await supabase.from("clients")
          .select("id").eq("org_id", orgId)
          .ilike("company", `%${input.client_name}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      const { data, error } = await supabase.from("service_tickets").insert({
        org_id: orgId,
        title: input.title,
        description: input.description || null,
        priority: input.priority || "normal",
        status: "open",
        client_id: clientId,
        created_by: userId,
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, action: "created_ticket" }
    }

    case "create_task": {
      let clientId = null
      if (input.client_name) {
        const { data: cl } = await supabase.from("clients")
          .select("id").eq("org_id", orgId)
          .ilike("company", `%${input.client_name}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      const { data, error } = await supabase.from("tasks").insert({
        org_id: orgId,
        assigned_to: userId,
        created_by: userId,
        title: input.title,
        due_date: input.due_date || null,
        client_id: clientId,
        priority: "normal",
        completed: false,
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, action: "created_task" }
    }

    case "create_contact": {
      // Find the client account by company name
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId)
        .ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client account found matching "${input.company}". Create the company first with create_client.` }
      const li = normalizeLinkedIn(input.linkedin_url)
      if ("error" in li) return { error: li.error }
      const { data, error } = await supabase.from("client_contacts").insert({
        org_id: orgId,
        client_id: client.id,
        full_name: input.full_name,
        email: input.email || null,
        phone: input.phone || null,
        title: input.title || null,
        is_primary: input.is_primary || false,
        notes: "",
        linkedin_url: li.url,
      }).select("id, full_name").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, full_name: data.full_name, company: client.company, action: "created_contact" }
    }

    case "update_client_poc": {
      if (!input.confirmed) return { error: "User confirmation required before updating the main POC." }
      const { data: client } = await supabase.from("clients")
        .select("id, company, client_name").eq("org_id", orgId)
        .ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      const { error } = await supabase.from("clients").update({ client_name: input.new_poc_name }).eq("id", client.id)
      if (error) return { error: error.message }
      return { success: true, company: client.company, previous_poc: client.client_name || "(none)", new_poc: input.new_poc_name, action: "updated_poc" }
    }

    case "get_pipeline_summary": {
      const { data: proposals } = await supabase.from("proposals")
        .select("status, proposal_value, pipeline_stage_id, pipeline_stages(name)")
        .eq("org_id", orgId)
      const summary = Object.create(null) as Record<string, { count: number; value: number }>
      for (const p of (proposals || [])) {
        const stage = p.pipeline_stages?.name || p.status || "Unknown"
        if (!summary[stage]) summary[stage] = { count: 0, value: 0 }
        summary[stage].count++
        summary[stage].value += p.proposal_value || 0
      }
      return { summary }
    }

    case "create_proposal": {
      const { data: profile } = await supabase.from("profiles")
        .select("full_name, email, org_id").eq("id", userId).single()
      const { data, error } = await supabase.from("proposals").insert({
        org_id: orgId,
        user_id: userId,
        proposal_name: input.proposal_name,
        company: input.company || null,
        client_name: input.client_name || null,
        client_email: input.client_email || null,
        proposal_value: input.proposal_value || 0,
        rep_name: profile?.full_name || null,
        rep_email: profile?.email || null,
        status: "Draft",
      }).select("id, proposal_name").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, proposal_name: data.proposal_name, action: "created_proposal" }
    }

    case "get_recent_activity": {
      const limit = Math.min(input.limit || 5, 10)
      if (input.type === "clients") {
        const { data } = await supabase.from("clients")
          .select("id, company, client_name, email, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        return { results: data || [] }
      }
      if (input.type === "proposals") {
        const { data } = await supabase.from("proposals")
          .select("id, proposal_name, company, status, proposal_value, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        return { results: data || [] }
      }
      if (input.type === "tickets") {
        const { data } = await supabase.from("service_tickets")
          .select("id, title, status, priority, created_at")
          .eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit)
        return { results: data || [] }
      }
      return { results: [] }
    }

    case "log_activity": {
      let clientId = null, proposalId = null
      if (input.company) {
        const { data: cl } = await supabase.from("clients")
          .select("id").eq("org_id", orgId)
          .ilike("company", `%${input.company}%`).limit(1).maybeSingle()
        clientId = cl?.id || null
      }
      if (input.proposal_name) {
        const { data: pr } = await supabase.from("proposals")
          .select("id, client_id").eq("org_id", orgId)
          .ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        if (pr) { proposalId = pr.id; if (!clientId) clientId = pr.client_id }
      }
      const { error: actErr } = await supabase.from("activities").insert({
        org_id: orgId,
        user_id: userId,
        client_id: clientId,
        proposal_id: proposalId,
        type: input.type,
        title: input.title,
        body: input.body || null,
        source: "user",
        outcome: validOutcome(input.type, input.outcome),
        occurred_at: new Date().toISOString(),
      })
      if (actErr) return { error: actErr.message }
      if (input.follow_up_date) {
        const { error: taskErr } = await supabase.from("tasks").insert({
          org_id: orgId,
          assigned_to: userId,
          created_by: userId,
          client_id: clientId,
          proposal_id: proposalId,
          title: `Follow up: ${input.title}`,
          due_date: input.follow_up_date,
          priority: "normal",
          completed: false,
        })
        if (taskErr) return { success: true, type: input.type, title: input.title, follow_up_created: false, follow_up_error: taskErr.message, action: "logged_activity" }
      }
      return { success: true, type: input.type, title: input.title, follow_up_created: !!input.follow_up_date, action: "logged_activity" }
    }

    case "get_deal_summary": {
      let proposal = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals")
          .select("id, proposal_name, company, client_name, status, proposal_value, created_at, pipeline_stages(name)")
          .eq("org_id", orgId)
          .ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        const { data } = await supabase.from("proposals")
          .select("id, proposal_name, company, client_name, status, proposal_value, created_at, pipeline_stages(name)")
          .eq("org_id", orgId)
          .ilike("company", `%${input.company}%`)
          .not("status", "in", '("Won","Lost")')
          .order("created_at", { ascending: false }).limit(1).maybeSingle()
        proposal = data
      }
      if (!proposal) return { error: "No matching proposal found." }

      const [{ data: activities }, { data: tasks }, { data: emails }] = await Promise.all([
        supabase.from("activities")
          .select("type, title, body, outcome, occurred_at, created_at, profiles(full_name)")
          .eq("proposal_id", proposal.id)
          .order("created_at", { ascending: false }).limit(10),
        supabase.from("tasks")
          .select("title, due_date, completed")
          .eq("org_id", orgId).eq("proposal_id", proposal.id)
          .eq("completed", false).limit(5),
        supabase.from("client_emails")
          .select("subject, sent_at, opened_at, open_count, to_email")
          .eq("proposal_id", proposal.id)
          .order("sent_at", { ascending: false }).limit(5),
      ])

      return {
        proposal: {
          name: proposal.proposal_name,
          company: proposal.company,
          contact: proposal.client_name,
          status: proposal.status,
          stage: proposal.pipeline_stages?.name || null,
          value: proposal.proposal_value,
          created: proposal.created_at,
        },
        recent_activity: (activities || []).map(a => ({ type: a.type, title: a.title, notes: a.body, by: a.profiles?.full_name, date: a.created_at })),
        open_tasks: tasks || [],
        email_history: (emails || []).map(e => ({
          subject: e.subject,
          sent: e.sent_at,
          opened: e.opened_at ?? null,
          open_count: e.open_count ?? 0,
          to: e.to_email,
        })),
      }
    }

    case "update_client": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId)
        .ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      const updates: Record<string, any> = {}
      if (input.email    !== undefined) updates.email    = input.email
      if (input.phone    !== undefined) updates.phone    = input.phone
      if (input.address  !== undefined) updates.address  = input.address
      if (input.city     !== undefined) updates.city     = input.city
      if (input.state    !== undefined) updates.state    = input.state
      if (input.zip      !== undefined) updates.zip      = input.zip
      if (input.website  !== undefined) updates.website  = input.website
      if (input.industry !== undefined) updates.industry = input.industry
      if (input.notes    !== undefined) updates.notes    = input.notes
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

    case "search_proposals": {
      let query = supabase.from("proposals")
        .select("id, proposal_name, company, client_name, status, proposal_value, created_at")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(8)
      if (input.status) query = query.ilike("status", `%${input.status}%`)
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
      return { results: data || [] }
    }

    case "get_client_overview": {
      const { data: client } = await supabase.from("clients")
        .select("id, company, client_name, email, phone, address, city, state, website, linkedin_url, notes")
        .eq("org_id", orgId)
        .ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }
      // Manufacturer partner tier (separate query: the column only exists once tiers are set up)
      const { data: tierRow, error: tierErr } = await supabase.from("clients").select("pricing_tier_id, pricing_tiers(name)").eq("id", client.id).maybeSingle()
      if (!tierErr && tierRow?.pricing_tier_id) Object.assign(client, { pricing_tier_id: tierRow.pricing_tier_id, partner_tier: tierRow.pricing_tiers?.name || null })
      const [{ data: proposals }, { data: tickets }, { data: tasks }] = await Promise.all([
        supabase.from("proposals")
          .select("id, proposal_name, status, proposal_value")
          .eq("org_id", orgId).eq("client_id", client.id)
          .not("status", "in", '("Won","Lost")').limit(5),
        supabase.from("service_tickets")
          .select("id, title, status, priority")
          .eq("org_id", orgId).eq("client_id", client.id)
          .neq("status", "closed").limit(5),
        supabase.from("tasks")
          .select("id, title, due_date, completed")
          .eq("org_id", orgId).eq("client_id", client.id)
          .eq("completed", false).limit(5),
      ])
      const [{ data: contacts }, clientTags] = await Promise.all([
        supabase.from("client_contacts").select("full_name, title, email, phone, linkedin_url, is_primary")
          .eq("org_id", orgId).eq("client_id", client.id).order("is_primary", { ascending: false }).limit(25),
        tagNamesFor(supabase, "client", client.id),
      ])
      return { client: { ...client, tags: clientTags }, contacts: contacts || [], open_proposals: proposals || [], open_tickets: tickets || [], pending_tasks: tasks || [] }
    }

    case "search_products": {
      // '*' so spec_sheet_url comes along once that column exists (an explicit list would break before then)
      let query = supabase.from("product_library")
        .select("*")
        .eq("org_id", orgId)
        .order("item_name")
        .limit(30)

      if (input.query) {
        const q = `%${input.query}%`
        query = query.or(`item_name.ilike.${q},part_number.ilike.${q},manufacturer.ilike.${q},description.ilike.${q}`)
      }
      if (input.category) query = query.ilike("category", `%${input.category}%`)
      if (input.manufacturer) query = query.ilike("manufacturer", `%${input.manufacturer}%`)

      const [{ data: products }, { data: orgRow }] = await Promise.all([
        query,
        supabase.from("organizations").select("org_type, name").eq("id", orgId).single(),
      ])
      const money = (v: any) => v != null ? `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : null

      // A manufacturer's own catalog (Catalog page) comes first, with partner tier prices
      let own: any[] = []
      let ownTiers: any[] = []
      if (orgRow?.org_type === "manufacturer") {
        let ownQuery = supabase.from("products")
          .select("*")
          .eq("org_id", orgId).eq("active", true).order("name").limit(30)
        if (input.query) {
          const safe = `%${String(input.query).replace(/[,()]/g, " ")}%`
          ownQuery = ownQuery.or(`name.ilike.${safe},part_number.ilike.${safe},description.ilike.${safe},category.ilike.${safe}`)
        }
        if (input.category) ownQuery = ownQuery.ilike("category", `%${input.category}%`)
        const [{ data }, tiersRes] = await Promise.all([
          ownQuery,
          supabase.from("pricing_tiers").select("id, name, default_discount_percent, category_discounts").eq("org_id", orgId).order("sort_order"),
        ])
        ownTiers = tiersRes.error ? [] : (tiersRes.data || [])
        own = (data || []).map((p: any) => {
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
            name: p.name, part_number: p.part_number || null, manufacturer: orgRow?.name || null,
            category: p.category || null, description: p.description || null, unit: p.unit || null,
            msrp: money(p.msrp),
            your_cost: money(p.your_cost), markup_percent: markup,
            customer_price: cost > 0 ? money(cost * (1 + markup / 100)) : null,
            ...(ownTiers.length ? { tier_prices, discountable: p.discountable !== false } : {}),
            spec_sheet_url: typeof p.spec_sheet_url === "string" && /^https?:\/\//i.test(p.spec_sheet_url) ? p.spec_sheet_url : null,
            source: "own catalog",
          }
        })
      }

      const lib = (products || []).map((p: any) => ({
        name: p.item_name,
        part_number: p.part_number || null,
        manufacturer: p.manufacturer || null,
        category: p.category || null,
        description: p.description || null,
        msrp: money(p.msrp),
        spec_sheet_url: typeof p.spec_sheet_url === "string" && /^https?:\/\//i.test(p.spec_sheet_url) ? p.spec_sheet_url : null,
      }))
      return {
        total: own.length + lib.length,
        ...(own.length ? { pricing_note: ownTiers.length
          ? "Items with source 'own catalog' are this company's own products, sold to partners at tier prices. When quoting a partner, use the price for that partner's tier from tier_prices (a client's pricing_tier_id matches an id in partner_tiers) and your_cost as the cost. If the partner has no tier, use MSRP."
          : "Items with source 'own catalog' are this company's own products. When adding them to a proposal, use your_cost as the cost and customer_price as the price (cost plus the product's default markup, the same as the app), unless the user asks for MSRP pricing." } : {}),
        ...(ownTiers.length ? { partner_tiers: ownTiers.map((t: any) => ({ id: t.id, name: t.name, default_discount_percent: t.default_discount_percent, category_discounts: t.category_discounts || {} })) } : {}),
        products: [...own, ...lib],
      }
    }

    case "get_inventory": {
      // Resolve warehouse filter first if provided
      let warehouseFilterId: string | null = null
      const { data: allWarehouses } = await supabase.from("warehouses")
        .select("id, name").eq("org_id", orgId)
      const warehouseMap: Record<string, string> = {}
      for (const w of (allWarehouses || [])) warehouseMap[w.id] = w.name

      if (input.warehouse) {
        const match = (allWarehouses || []).find((w: any) =>
          w.name.toLowerCase().includes(input.warehouse.toLowerCase())
        )
        if (match) warehouseFilterId = match.id
      }

      let query = supabase.from("inventory_items")
        .select("part_number, description, qty_on_hand, qty_reserved, min_stock_level, warehouse_id")
        .eq("org_id", orgId)
        .order("description")
        .limit(50)

      if (input.query) {
        const q = `%${input.query}%`
        query = query.or(`description.ilike.${q},part_number.ilike.${q}`)
      }
      if (warehouseFilterId) {
        query = query.eq("warehouse_id", warehouseFilterId)
      }

      const { data: items, error: invError } = await query
      if (invError) return { error: `Inventory query failed: ${invError.message}` }
      let results = (items || []).map((i: any) => ({
        part_number: i.part_number || null,
        description: i.description,
        on_hand: i.qty_on_hand ?? 0,
        reserved: i.qty_reserved ?? 0,
        available: (i.qty_on_hand ?? 0) - (i.qty_reserved ?? 0),
        min_stock_level: i.min_stock_level ?? null,
        warehouse: i.warehouse_id ? (warehouseMap[i.warehouse_id] || null) : null,
      }))

      if (input.filter === "out_of_stock") {
        results = results.filter((i: any) => i.on_hand <= 0)
      } else if (input.filter === "low_stock") {
        results = results.filter((i: any) => i.min_stock_level != null && i.on_hand <= i.min_stock_level && i.on_hand > 0)
      }

      return { total_items: results.length, items: results }
    }

    case "update_proposal_status": {
      if (!input.confirmed) return { error: "User confirmation required before marking a proposal Won or Lost." }
      let proposal = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, status, org_id")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company, status, org_id")
          .eq("org_id", orgId).ilike("company", `%${input.company}%`)
          .not("status", "in", '("Won","Lost")').order("created_at", { ascending: false }).limit(1).maybeSingle()
        proposal = data
      }
      if (!proposal) return { error: "No matching proposal found." }
      if (proposal.status === input.status) return { error: `Proposal is already marked ${input.status}.` }

      if (input.status === "Won" && await isManufacturerOrg(supabase, orgId)) {
        // Manufacturers: Won → an order on the Orders page, not a job
        const res = await ensureOrderForWon(supabase, proposal.id)
        if (res.error) console.error("won order:", res.error)
      } else if (input.status === "Won") {
        // Create a job for Won proposals
        const { data: existingJob } = await supabase.from("jobs").select("id").eq("proposal_id", proposal.id).maybeSingle()
        if (!existingJob) {
          const { data: orgData } = await supabase.from("organizations").select("job_counter").eq("id", orgId).single()
          const jobNumber = `JOB-${orgData?.job_counter || 1000}`
          await supabase.from("organizations").update({ job_counter: (orgData?.job_counter || 1000) + 1 }).eq("id", orgId)
          await supabase.from("jobs").insert({
            org_id: orgId, proposal_id: proposal.id, job_number: jobNumber,
            name: proposal.proposal_name, status: "Pending",
          })
        }
      }

      const { error } = await supabase.from("proposals").update({ status: input.status }).eq("id", proposal.id)
      if (error) return { error: error.message }
      return { success: true, proposal_name: proposal.proposal_name, company: proposal.company, status: input.status, action: "updated_proposal_status" }
    }

    case "update_proposal": {
      let proposal = null
      if (input.proposal_name) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company")
          .eq("org_id", orgId).ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposal = data
      } else if (input.company) {
        const { data } = await supabase.from("proposals").select("id, proposal_name, company")
          .eq("org_id", orgId).ilike("company", `%${input.company}%`)
          .not("status", "in", '("Won","Lost")').order("created_at", { ascending: false }).limit(1).maybeSingle()
        proposal = data
      }
      if (!proposal) return { error: "No matching proposal found." }

      const updates: Record<string, any> = {}
      if (input.close_date) updates.close_date = input.close_date
      if (input.proposal_value !== undefined) updates.proposal_value = input.proposal_value

      if (input.stage_name) {
        const { data: stage } = await supabase.from("pipeline_stages")
          .select("id, name").eq("org_id", orgId).ilike("name", `%${input.stage_name}%`).limit(1).maybeSingle()
        if (!stage) return { error: `No pipeline stage found matching "${input.stage_name}".` }
        updates.pipeline_stage_id = stage.id
      }

      if (Object.keys(updates).length === 0) return { error: "No fields provided to update." }
      const { error } = await supabase.from("proposals").update(updates).eq("id", proposal.id)
      if (error) return { error: error.message }
      return { success: true, proposal_name: proposal.proposal_name, company: proposal.company, updated_fields: Object.keys(updates), action: "updated_proposal" }
    }

    case "create_invoice": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }

      let proposalId = null
      if (input.proposal_name) {
        const { data: pr } = await supabase.from("proposals")
          .select("id").eq("org_id", orgId).eq("client_id", client.id)
          .ilike("proposal_name", `%${input.proposal_name}%`).limit(1).maybeSingle()
        proposalId = pr?.id || null
      }

      // Get next invoice number
      const { data: orgData } = await supabase.from("organizations").select("invoice_counter").eq("id", orgId).single()
      const counter = (orgData?.invoice_counter || 1000) + 1
      await supabase.from("organizations").update({ invoice_counter: counter }).eq("id", orgId)
      const invoiceNumber = `INV-${counter}`

      const today = new Date().toISOString().split("T")[0]
      const dueDays = input.due_days ?? 30
      const dueDate = new Date(Date.now() + dueDays * 86400000).toISOString().split("T")[0]
      const amount = input.amount

      const { data: inv, error } = await supabase.from("invoices").insert({
        org_id: orgId,
        client_id: client.id,
        proposal_id: proposalId,
        invoice_number: invoiceNumber,
        status: "Draft",
        issued_date: today,
        due_date: dueDate,
        subtotal: amount,
        tax_percent: 0,
        tax_amount: 0,
        total: amount,
        amount_paid: 0,
        balance_due: amount,
        description: input.description || `Invoice for ${client.company}`,
      }).select("id, invoice_number").single()
      if (error) return { error: error.message }
      return { success: true, id: inv.id, invoice_number: inv.invoice_number, amount, due_date: dueDate, action: "created_invoice" }
    }

    case "schedule_meeting": {
      const { data: client } = await supabase.from("clients")
        .select("id, company").eq("org_id", orgId).ilike("company", `%${input.company}%`).limit(1).maybeSingle()
      if (!client) return { error: `No client found matching "${input.company}".` }

      const { data, error } = await supabase.from("tasks").insert({
        org_id: orgId,
        assigned_to: userId,
        created_by: userId,
        client_id: client.id,
        title: input.title,
        due_date: input.date,
        start_time: input.time || null,
        duration_minutes: input.duration_minutes || 60,
        meeting_type: input.meeting_type || "Sales Call",
        is_virtual: input.is_virtual || false,
        meeting_notes: input.notes || null,
        completed: false,
        priority: "normal",
      }).select("id, title").single()
      if (error) return { error: error.message }
      return { success: true, id: data.id, title: data.title, company: client.company, date: input.date, time: input.time || null, action: "scheduled_meeting" }
    }

    case "get_reports": {
      const periodDays = input.period_days ?? 90
      const since = new Date(Date.now() - periodDays * 86400000).toISOString().split("T")[0]

      if (input.type === "revenue_by_rep") {
        const { data: proposals } = await supabase.from("proposals")
          .select("rep_name, proposal_value, status, created_at")
          .eq("org_id", orgId).gte("created_at", since)
        const repMap: Record<string, { won: number; active: number; count: number }> = {}
        for (const p of (proposals || [])) {
          const rep = p.rep_name || "Unassigned"
          if (!repMap[rep]) repMap[rep] = { won: 0, active: 0, count: 0 }
          repMap[rep].count++
          if (p.status === "Won") repMap[rep].won += p.proposal_value || 0
          else if (!["Lost"].includes(p.status)) repMap[rep].active += p.proposal_value || 0
        }
        return { period_days: periodDays, by_rep: Object.entries(repMap).map(([rep, d]) => ({ rep, ...d })).sort((a, b) => b.won - a.won) }
      }

      if (input.type === "win_rate") {
        const { data: proposals } = await supabase.from("proposals")
          .select("status, proposal_value, rep_name").eq("org_id", orgId).gte("created_at", since)
        const total = (proposals || []).length
        const won = (proposals || []).filter(p => p.status === "Won").length
        const lost = (proposals || []).filter(p => p.status === "Lost").length
        const wonValue = (proposals || []).filter(p => p.status === "Won").reduce((s, p) => s + (p.proposal_value || 0), 0)
        return { period_days: periodDays, total_proposals: total, won, lost, open: total - won - lost, win_rate_pct: total > 0 ? Math.round((won / (won + lost || 1)) * 100) : 0, won_value: wonValue }
      }

      if (input.type === "pipeline_value") {
        const { data: proposals } = await supabase.from("proposals")
          .select("status, proposal_value, pipeline_stages(name)").eq("org_id", orgId)
          .not("status", "in", '("Won","Lost")')
        const total = (proposals || []).reduce((s, p) => s + (p.proposal_value || 0), 0)
        const byStage: Record<string, number> = {}
        for (const p of (proposals || [])) {
          const stage = (p.pipeline_stages as any)?.name || p.status || "Unknown"
          byStage[stage] = (byStage[stage] || 0) + (p.proposal_value || 0)
        }
        return { total_pipeline: total, by_stage: byStage }
      }

      if (input.type === "top_clients") {
        const { data: proposals } = await supabase.from("proposals")
          .select("company, client_id, proposal_value, status").eq("org_id", orgId).gte("created_at", since)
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

    default:
      return { error: `Unknown tool: ${name}` }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })

  const { profile, error: authError } = await validateUser(req)
  if (authError) return new Response(JSON.stringify({ error: authError }), { status: 401, headers: corsHeaders })

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  )

  // Block technicians
  const effectiveRole = profile.org_role || profile.role || ''
  if (effectiveRole === 'technician') {
    return new Response(JSON.stringify({ error: "AI Agent not available for technicians" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" }
    })
  }

  // Check feature flag + load limit
  const { data: org } = await supabase.from("organizations")
    .select("feature_ai_agent, ai_request_limit, feature_designer_only").eq("id", profile.org_id).single()
  if (!org?.feature_ai_agent || org?.feature_designer_only) {
    return new Response(JSON.stringify({ error: "AI Agent not enabled for this organization" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" }
    })
  }

  // Usage gate
  const usageError = await checkAndIncrementAIUsage(profile.org_id)
  if (usageError) {
    return new Response(JSON.stringify({ error: usageError }), {
      status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" }
    })
  }

  // Build permission map — mirrors frontend usePermissions logic
  const isAdmin = profile.org_role === 'admin' || profile.role === 'admin'
  const baseRole = (profile.org_roles as any)?.base_role || profile.org_role || profile.role || 'rep'
  const orgRoleWithBase = profile.org_roles
    ? ((profile.org_roles as any).base_role ? profile.org_roles : { ...(profile.org_roles as any), base_role: baseRole })
    : baseRole === 'technician'
    ? { base_role: 'technician', permissions: {}, is_admin: false }
    : null
  const userPerms = buildPerms(orgRoleWithBase, profile.permission_overrides, isAdmin)

  try {
    const { messages, helpMode } = await req.json()
    if (!messages?.length) return new Response(JSON.stringify({ error: "messages required" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
    })

    const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY")!

    const helpContext = `
ForgePt is a field service and sales management platform for integrators, contractors, and field service companies. Here is what it can do:

PROPOSALS: Create, edit, and send proposals with a BOM (bill of materials), scope of work (AI-generated or manual), labor items, tax, and markup. Export to PDF or DOCX. Send to clients with e-signature support. Pipeline view (Kanban board) tracks stages. Forecast page shows weighted revenue projections.

SITE NOTES: Internal job site notes live on the proposal page (Site Notes card) and in the Designer (Site Notes tab); both show the same notes and all revisions share them. Never shown to the customer. Only the author or an admin can edit/delete. Each note has a Use in SOW checkbox (saved for a future SOW feature). With the AI agent enabled, Organize with AI cleans up rough typed notes into one organized note before it is added (original text kept, Show original), and Summarize with AI drafts site conditions, client requests, concerns and open questions, which can be saved as a note or copied. You (the agent) cannot read site notes yet.
LEADS: Leads page (menu > Leads, CRM orgs) holds prospects that are not deals yet; they stay out of pipeline/forecast/KPIs. + New Lead needs only a name. Statuses: New, Contacted, Qualified, Unqualified, Converted. Owner: your own leads, Unassigned (anyone can Claim), admins can assign. Only owner or admin can edit/delete. Convert: create a new client (commercial/residential) or link an existing client; the person becomes a contact, lead details are logged as a note on the client, and Start a proposal next opens New Proposal prefilled. You (the agent) cannot read or create leads yet.
CLIENTS & CRM: Store clients with contacts, addresses, and linked proposals. A contact can have extra phone numbers: open the contact on the client page and click + Add another number (types Mobile, Office, Home, Fax, Other; the main number can have a type too; up to 10 extras). The main Phone field stays the one used in pickers and service tickets. Tasks and follow-ups can be linked to clients. Zoho CRM and QBO customer sync available.

ACTIVITY LOGGING: On a client's Activity tab or a proposal's Activity section, the box at the top logs a Note, Call, Email or Meeting. Type what happened: the first line becomes the title, the rest becomes notes; Log button or ⌘/Ctrl + Enter saves. Calls have an outcome (Connected, Left voicemail, No answer); meetings have Held or No-show. "When" defaults to Just now; Earlier… sets the real date/time it happened (no future times). Optional contact and proposal can be linked. Follow up (Tomorrow, 3 days, 1 week, Pick date) creates a task linked to the client/proposal. An Upcoming list above the timeline shows open tasks; check the box to complete one. The timeline is grouped by day with filters (All, Calls, Emails, Meetings, Notes, Updates). Automatic updates (status changes, signatures, invoices) show as small gray lines and can't be edited. Use the ⋯ menu on an entry to Edit or Delete it: people can change their own entries, admins anyone's. Edited entries show an Edited tag (hover/tap: who edited it and when); entries logged on someone else's behalf show "logged by"; deleted entries are kept in a history record with who deleted them. Managers can also log activity for a rep from the Sales KPIs page.

DEAL TEAMS: On a proposal, the Deal team button (replaces the old Share button) adds teammates with a role — defaults Sales Engineer, Project Manager, Estimator, Co-rep; admins edit the list in Settings → Team → Deal team roles. Team members can view and edit the deal, get an email and bell notification when added, and get bell notifications when the deal changes stage or is won/lost (not for their own changes). Deals you're on the team for appear on Proposals and Pipeline even if you can only see your own deals; the "Anyone on deal" filter shows every deal a person owns or is on (e.g. a Sales Engineer's workload). The job page shows the deal team; assigning a PM on a job adds them as Project Manager. Team members don't get sales credit yet — the owner does.

INVOICES: Create invoices from proposals or standalone. Track status (Draft, Sent, Partially Paid, Paid, Overdue). Connect to QuickBooks Online or Stripe for payment. Auto-invoice engine bills recurring line items automatically.

PURCHASE ORDERS: Generate POs from proposal line items, grouped by vendor. Track PO status (Sent, Partial, Received, Cancelled).

ORDERS (Orders page): Fulfillment orders. For manufacturers, marking a deal Won (on the proposal, by dragging it to Won on the Pipeline, through the AI agent, or when the customer e-signs) automatically creates an order with all its items — manufacturers don't get jobs. Convert to Order in the parts list's More menu still works if one is needed manually. Status steps Draft → In Production → Packed → Shipped → Delivered; ship-to, requested shipping (for manufacturers this is set on the proposal as Requested Shipping and carries over to the order when Won; once tracking numbers exist the customer PDF shows tracking instead of it), expected ship date, notes, received qty per item. Tracking: add as many tracking numbers as needed (+ Add tracking number), each with a carrier (UPS, FedEx, USPS, DHL, Other); the carrier is guessed from the number's format, and Track ↗ opens the carrier's tracking page. For Other, a tracking link can be pasted (https:// only). Items can ship separately: each line item has a Shipped via dropdown to pick which tracking number it went out with (e.g. some UPS, some FedEx); the customer PDF then shows a Tracking column per item. A Won manufacturer proposal shows View Order (ORD-…) at the top (or + Create Order if none), linking to that order. Manufacturers can click ↓ PDF on an order for a customer copy (their logo, color and font; no prices; tracking links; items and quantities; Order Confirmation before shipping, Shipping Confirmation after). The "Notes to customer" box is printed on that PDF; the regular Notes field is internal.

JOBS: Track field installations linked to proposals. Assign technicians, set checklists, track progress. Technicians see their own jobs. Tech Log: daily hours and work notes per job or service ticket; logs can be edited with the Edit button (date, hours, summary, issues, materials — on job logs: change quantities, remove, or add items from the job's parts list) — techs edit their own, admins and project managers can edit anyone's. PMs/admins can also add labor hours for a specific tech from the job's Cost Report (true-up).

SERVICE TICKETS: Help-desk style ticketing. Assign to techs, set priority (Low/Normal/High/Urgent). Clients can submit via inbound email. Dispatch board for visual scheduling.

TASKS: CRM tasks with due dates, linked to clients/proposals. Daily reminders via email and bell notifications. Calendar view available.

CONTRACTS: Track service agreements and maintenance contracts. Alert on expiring contracts. Recurring Items tab shows items set for auto-invoicing.

DESIGNER: Floor plan design tool — upload drawings, place security/AV symbols, assign products from catalog. Approve & Push to BOM writes all devices + labor to the proposal automatically. Approve & Push pricing: integrators price from Product Library (cheapest vendor cost + default markup); manufacturers price from their Catalog by part number at the partner tier (proposal tier, else client tier, + deal-reg points; no tier = cost + markup); unmatched lines are Needs Pricing. Quote PDF layout: Settings → Proposals → Quote Layout = Classic (color banner, separate Part # column, logo size options) or Clean (Quote # and date, Prepared For / Sales Rep, TOTAL box with expiry, Project bar with partner tier, bold part # over item name — blue link when it has a spec sheet — footer with quote # and page X of Y). Color Bands on = brand color, off = grey. Manufacturers default to Clean, integrators to Classic. The signed copy saved when the customer signs online follows the same layout. Undo/redo on the drawing: Ctrl+Z / Ctrl+Y (⌘Z / ⇧⌘Z on Mac) or the arrows next to zoom — covers placing, moving, rotating, deleting devices (restores components and cable links), cable runs, pathways and markups; up to 50 steps per sheet, resets on sheet switch, off while offline; side-panel edits are not included.

PRODUCT LIBRARY: Org-wide product catalog. Import from Excel or QuickBooks. Used in proposals and Designer placements.

CATALOG & SPEC SHEETS: Integrators add spec sheet links on the Product Library page (Spec Sheet Link box in New Product or Edit; the Excel template has a "Spec Sheet URL" column, and importing it adds or updates links for existing part numbers). Each product on the Catalog page (manufacturers) can also have a Spec Sheet Link (an https:// web address to the product's data sheet). Add it in the New Product form or with Edit on the product row; the Excel template also has a "Spec Sheet URL" column. Only normal web links are accepted (no javascript:, data: or file links, no links with a username/password, no bare IP addresses); a typed link without https:// gets it added. The form shows which website the link goes to and has a Test link button. On proposal PDFs and the client signing page, any line whose part number matches a catalog product with a link shows the part # in blue and clickable; lines without a link stay plain. Links are looked up when the PDF is made, so adding a link later also updates older proposals. While building a quote, the proposal parts list shows part numbers with a spec sheet in blue with a document icon (click to open), Product Library search results show a blue Spec tag, and in edit mode a document icon appears next to the Part # box when the part number matches.

PROPOSAL PRICING DISPLAY: Hide Material Unit Prices and Hide Labor Breakdown hide per-item/per-role prices, but customer PDFs, Word downloads and the signing page always show totals and the Grand Total. Only the Installer Copy has no pricing.

PROPOSAL DEFAULTS: Settings → Proposals → Proposal Defaults has a Cover Page toggle that sets whether new proposals start with a cover page (each proposal can still be switched on/off). Manufacturers also get a Standard Scope of Work in Settings → Proposals (reps click "Use standard SOW" on a proposal instead of generating one with AI) and Product Wizards (Settings → Product Wizards: question-and-rule wizards that build a parts list; edit in the app or upload/export Excel; run from the proposal parts list).

REPORTS: Revenue by rep, proposal win rates, pipeline analytics. Admin-only. Sales KPIs page has a period filter — use the ‹ › arrows to navigate to previous weeks or months, and the Weekly/Monthly buttons to switch period type. Sales KPIs layout: summary rings per metric (team total vs team target, change vs last period), a manager leaderboard (one row per rep, actual/target per metric, click a number for the records, sortable columns, Log / Targets / CSV per row, Export CSV for the team), an Activity by day chart, and an Activity feed of logged calls, emails, meetings, notes, new proposals and deals won, filterable by rep and type. Reps see only their own.

INVENTORY: Track stock levels for products. Add items, set quantities, record adjustments.

AI AGENT: The floating orange chat button (bottom-right). Can create clients, tickets, tasks, and proposals, search clients, and show pipeline summary — all via natural language.

NOTIFICATIONS: Bell icon in sidebar. Fires for: tasks due today or overdue, overdue invoices, auto-sent invoices. Proposal signed notification and invoice paid notification are also tracked.

SETTINGS: Upload logo, set brand color, terms and conditions. Rate Card sets labor roles and rates. Calendar integrations (Google, Microsoft). API keys for external integrations. Security tab: enable or disable two-factor authentication (TOTP) using an authenticator app like Google Authenticator or Authy. Support tab: find your 8-character support code (used to identify your account when contacting support), and step-by-step instructions for Google Remote Desktop (desktop) and iOS screen recording for remote support sessions.

INTEGRATIONS: QuickBooks Online (invoices, customers, payments), Zoho CRM (accounts, contacts), Square (payments), Stripe (subscriptions and client payments), REST API for custom integrations.`

    const systemPrompt = helpMode
      ? `You are the ForgePt Help Assistant, embedded in the Help & FAQ page of ForgePt — a field service and sales management platform for integrators and contractors.

Your job is to answer questions about how ForgePt works. Be clear, helpful, and specific. When explaining where to find something, name the exact page or button. Keep answers concise — 2–4 sentences for simple questions, a short numbered list for multi-step processes.

If a user wants to DO something (create a client, ticket, etc.) rather than learn about it, let them know they can use the orange chat button in the bottom-right corner of any page to take action directly.
${helpContext}

Today's date is ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`
      : `You are a helpful assistant built into ForgePt, a field service and sales management platform. You help users manage their business by creating and retrieving data through natural language.

You have access to tools to create and update clients, search clients and proposals, log activity (calls, emails, meetings, notes) against clients or proposals, get a deal summary with AI recommendations, get a full client overview, create service tickets, tasks, proposals, and invoices, view pipeline summaries, look up inventory stock levels, search the product library, schedule meetings, pull revenue and win-rate reports, update a proposal's stage or close date, mark proposals as Won or Lost, and tag clients, contacts and proposals (tags are shared labels like "Tier 1" or "Hospital"; a proposal also carries its client's tags). You can also answer questions about how ForgePt features work.
- When a user asks about inventory, stock levels, what's in stock, or what parts are on hand — always call get_inventory. Never say inventory is empty without calling it first.
${helpContext}

Guidelines:
- Be concise and action-oriented. When a user asks you to create something, do it immediately — don't ask for confirmation unless critical info is missing.
- When you create something, always mention what was created and that the user can find it in the app.
- If a required field is missing (like company name for a client), ask for just that field.
- Format dollar amounts with $ and commas. Format dates as Month Day, Year.
- IMPORTANT: When adding a contact person to an existing company, always use create_contact (not create_client). create_client creates a new company account. create_contact adds a person to an existing company's Contacts tab.
- When creating a new client, use create_client for the company (with address, website, industry, notes), then immediately follow up with create_contact to add the primary contact person (name, title, email, phone) — do both in sequence without asking.
- NEVER use create_client to change the main POC on an existing client — that creates a duplicate. To change the main POC, use update_client_poc. Always search the client first, tell the user the current POC ("Pinnacle Group's main POC is currently Marcus Delgado — replace with Sarah Chen?"), and only call update_client_poc after the user confirms.
- Tags: call list_tags before creating a new tag and reuse an existing name when one fits ("Hospital", not "Hospitals"). Use the tag filter on search_clients / search_proposals for questions like "my Tier 1 deals".
- Today's date is ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`

    // Agentic loop — keep calling Claude until it stops using tools
    let currentMessages = [...messages]
    const toolResults: any[] = []

    for (let i = 0; i < 5; i++) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": anthropicKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 1024,
          system: systemPrompt,
          ...(helpMode ? {} : { tools: TOOLS }),
          messages: currentMessages,
        }),
      })

      const data = await res.json()
      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))

      if (data.stop_reason === "end_turn") {
        const text = data.content.find((b: any) => b.type === "text")?.text || ""
        return new Response(JSON.stringify({ reply: text, toolResults }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        })
      }

      if (data.stop_reason === "tool_use") {
        // Execute all tool calls
        const toolUseBlocks = data.content.filter((b: any) => b.type === "tool_use")
        const toolResultBlocks = []

        for (const block of toolUseBlocks) {
          const result = await executeTool(block.name, block.input, supabase, profile.org_id, profile.id, userPerms)
          toolResults.push({ tool: block.name, input: block.input, result })
          toolResultBlocks.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: JSON.stringify(result),
          })
        }

        currentMessages = [
          ...currentMessages,
          { role: "assistant", content: data.content },
          { role: "user", content: toolResultBlocks },
        ]
        continue
      }

      // Unexpected stop reason
      break
    }

    return new Response(JSON.stringify({ reply: "I wasn't able to complete that request. Please try again.", toolResults }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    })

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    })
  }
})
