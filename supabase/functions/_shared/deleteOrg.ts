// Deletes a whole organization and everything in it. Used by delete-org-users (SuperAdmin) and delete-account.
// Service-role client required.
// Returns the profile ids that belonged to the org (their auth logins are deleted by the caller).
import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2"

async function del(admin: SupabaseClient, table: string, col: string, ids: string[]) {
  if (!ids.length) return
  const { error } = await admin.from(table).delete().in(col, ids)
  if (error) console.error(`delete ${table}:`, error.message)
}

async function delEq(admin: SupabaseClient, table: string, col: string, val: string) {
  const { error } = await admin.from(table).delete().eq(col, val)
  if (error) console.error(`delete ${table}:`, error.message)
}

export async function deleteOrgData(admin: SupabaseClient, orgId: string): Promise<{ profileIds: string[], orgError: string | null }> {
  const ids = (r: { data: any[] | null }) => r.data?.map((x: any) => x.id) ?? []

  const [proposalIds, jobIds, stIds, sheetIds, clientIds, templateIds, poIds, productLibIds, invoiceIds, orderIds, profileIds] = await Promise.all([
    admin.from('proposals').select('id').eq('org_id', orgId).then(ids),
    admin.from('jobs').select('id').eq('org_id', orgId).then(ids),
    admin.from('service_tickets').select('id').eq('org_id', orgId).then(ids),
    admin.from('drawing_sheets').select('id').eq('org_id', orgId).then(ids),
    admin.from('clients').select('id').eq('org_id', orgId).then(ids),
    admin.from('templates').select('id').eq('org_id', orgId).then(ids),
    admin.from('purchase_orders').select('id').eq('org_id', orgId).then(ids),
    admin.from('product_library').select('id').eq('org_id', orgId).then(ids),
    admin.from('invoices').select('id').eq('org_id', orgId).then(ids),
    admin.from('manufacturer_orders').select('id').eq('org_id', orgId).then(ids),
    admin.from('profiles').select('id').eq('org_id', orgId).then(ids),
  ])
  const teamIds = await admin.from('teams').select('id').eq('org_id', orgId).then(ids)

  const placementIds = sheetIds.length
    ? (await admin.from('drawing_placements').select('id').in('drawing_sheet_id', sheetIds)).data?.map((x: any) => x.id) ?? []
    : []

  // Phase 1 — leaf records
  await Promise.all([
    del(admin, 'placement_components', 'placement_id', placementIds),
    del(admin, 'proposal_activity', 'proposal_id', proposalIds),
    del(admin, 'proposal_photos', 'proposal_id', proposalIds),
    del(admin, 'proposal_sections', 'proposal_id', proposalIds),
    del(admin, 'change_orders', 'proposal_id', proposalIds),
    del(admin, 'rfq_requests', 'proposal_id', proposalIds),
    del(admin, 'bom_line_items', 'proposal_id', proposalIds),
    del(admin, 'drawing_packages', 'proposal_id', proposalIds),
    del(admin, 'job_checklist_items', 'job_id', jobIds),
    del(admin, 'job_photos', 'job_id', jobIds),
    del(admin, 'job_tech_schedules', 'job_id', jobIds),
    del(admin, 'tech_daily_logs', 'job_id', jobIds),
    del(admin, 'service_ticket_photos', 'service_ticket_id', stIds),
    del(admin, 'client_contacts', 'client_id', clientIds),
    del(admin, 'client_locations', 'client_id', clientIds),
    del(admin, 'template_line_items', 'template_id', templateIds),
    del(admin, 'purchase_order_line_items', 'purchase_order_id', poIds),
    del(admin, 'invoice_payments', 'invoice_id', invoiceIds),
    del(admin, 'invoice_line_items', 'invoice_id', invoiceIds),
    del(admin, 'manufacturer_order_items', 'order_id', orderIds),
    del(admin, 'product_library_pricing', 'product_id', productLibIds),
    del(admin, 'team_members', 'team_id', teamIds),
    // Same tables again by org_id — catches rows whose parent was already gone
    delEq(admin, 'proposal_activity', 'org_id', orgId),
    delEq(admin, 'proposal_photos', 'org_id', orgId),
    delEq(admin, 'proposal_sections', 'org_id', orgId),
    delEq(admin, 'change_orders', 'org_id', orgId),
    delEq(admin, 'rfq_requests', 'org_id', orgId),
    delEq(admin, 'job_checklist_items', 'org_id', orgId),
    delEq(admin, 'tech_daily_logs', 'org_id', orgId),
    delEq(admin, 'client_locations', 'org_id', orgId),
    delEq(admin, 'product_library_pricing', 'org_id', orgId),
  ])

  // Phase 2 — drawing sheet children
  await Promise.all([
    del(admin, 'drawing_placements', 'drawing_sheet_id', sheetIds),
    del(admin, 'cable_runs', 'drawing_sheet_id', sheetIds),
    del(admin, 'vertical_rises', 'drawing_sheet_id', sheetIds),
  ])

  await delEq(admin, 'drawing_sheets', 'org_id', orgId)
  await delEq(admin, 'proposals', 'org_id', orgId)
  await delEq(admin, 'pipeline_stages', 'org_id', orgId)

  await Promise.all([
    delEq(admin, 'activities', 'org_id', orgId),
    delEq(admin, 'notifications', 'org_id', orgId),
    delEq(admin, 'jobs', 'org_id', orgId),
    delEq(admin, 'service_tickets', 'org_id', orgId),
    delEq(admin, 'invoices', 'org_id', orgId),
    delEq(admin, 'purchase_orders', 'org_id', orgId),
    delEq(admin, 'manufacturer_orders', 'org_id', orgId),
    delEq(admin, 'clients', 'org_id', orgId),
    delEq(admin, 'templates', 'org_id', orgId),
    delEq(admin, 'vendors', 'org_id', orgId),
    delEq(admin, 'contracts', 'org_id', orgId),
    delEq(admin, 'tasks', 'org_id', orgId),
    delEq(admin, 'product_library', 'org_id', orgId),
    delEq(admin, 'labor_rates', 'org_id', orgId),
    delEq(admin, 'targets', 'org_id', orgId),
    delEq(admin, 'client_emails', 'org_id', orgId),
    delEq(admin, 'api_keys', 'org_id', orgId),
    delEq(admin, 'push_tokens', 'org_id', orgId),
    delEq(admin, 'teams', 'org_id', orgId),
  ])
  // Catalog products last — placements and BOM lines that pointed at them are gone by now
  await delEq(admin, 'products', 'org_id', orgId)

  // Anything left that still points at this company's people (e.g. rows missing org_id) would block deleting
  // their profiles: remove their own items, and clear references to them.
  if (profileIds.length) {
    await Promise.all([
      del(admin, 'notifications', 'user_id', profileIds),
      del(admin, 'api_keys', 'user_id', profileIds),
      del(admin, 'push_tokens', 'user_id', profileIds),
      del(admin, 'team_members', 'profile_id', profileIds),
      del(admin, 'targets', 'profile_id', profileIds),
      del(admin, 'activities', 'user_id', profileIds),
      del(admin, 'proposal_activity', 'user_id', profileIds),
      del(admin, 'proposal_photos', 'user_id', profileIds),
      del(admin, 'tech_daily_logs', 'user_id', profileIds),
      del(admin, 'job_photos', 'uploaded_by', profileIds),
      del(admin, 'service_ticket_photos', 'uploaded_by', profileIds),
      del(admin, 'client_emails', 'sent_by', profileIds),
      del(admin, 'tasks', 'created_by', profileIds),
      del(admin, 'tasks', 'assigned_to', profileIds),
    ])
    const clear = async (table: string, col: string) => {
      const { error } = await admin.from(table).update({ [col]: null }).in(col, profileIds)
      if (error) console.error(`clear ${table}.${col}:`, error.message)
    }
    await Promise.all([
      clear('jobs', 'tech_id'), clear('jobs', 'assigned_pm'),
      clear('job_checklist_items', 'completed_by'),
      clear('service_tickets', 'assigned_tech_id'),
      clear('teams', 'manager_id'),
      clear('drawing_sheets', 'approved_by'),
    ])
  }

  const { error: profErr } = await admin.from('profiles').delete().eq('org_id', orgId)
  if (profErr) {
    console.error('delete profiles:', profErr.message)
    return { profileIds, orgError: `couldn't delete the company's users: ${profErr.message}` }
  }
  const { error: orgErr } = await admin.from('organizations').delete().eq('id', orgId)
  return { profileIds, orgError: orgErr?.message ?? null }
}
