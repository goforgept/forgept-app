// Manufacturers: a Won deal becomes a fulfillment order (Orders page), not a job.
// Mirrors src/lib/wonOrder.js. Never makes a second order for the same proposal.
// deno-lint-ignore-file no-explicit-any

export async function isManufacturerOrg(db: any, orgId: string): Promise<boolean> {
  const { data } = await db.from('organizations').select('org_type').eq('id', orgId).maybeSingle()
  return data?.org_type === 'manufacturer'
}

export async function ensureOrderForWon(db: any, proposalId: string): Promise<{ order?: any; created?: boolean; error?: string }> {
  const { data: existing, error: exErr } = await db.from('manufacturer_orders')
    .select('id, order_number').eq('proposal_id', proposalId).limit(1)
  if (exErr) return { error: exErr.message }
  if (existing?.length) return { order: existing[0], created: false }

  const { data: proposal, error: pErr } = await db.from('proposals')
    .select('*').eq('id', proposalId).single()   // '*' so shipping_method comes along if that column exists
  if (pErr || !proposal) return { error: pErr?.message || 'Proposal not found' }

  const { data: lines } = await db.from('bom_line_items')
    .select('item_name, part_number_sku, quantity, unit, customer_price_unit, customer_price_total')
    .eq('proposal_id', proposalId)
  const items: any[] = lines || []

  const join = (r: any) => r ? [r.address, r.city, r.state, r.zip].filter(Boolean).join(', ') : ''
  let shipTo = ''
  if (proposal.location_id) {
    const { data: loc } = await db.from('client_locations').select('address, city, state, zip').eq('id', proposal.location_id).maybeSingle()
    shipTo = join(loc)
  }
  if (!shipTo && proposal.client_id) {
    const { data: client } = await db.from('clients').select('address, city, state, zip').eq('id', proposal.client_id).maybeSingle()
    shipTo = join(client)
  }

  const { data: org, error: oErr } = await db.from('organizations').select('po_counter').eq('id', proposal.org_id).single()
  if (oErr) return { error: oErr.message }
  const counter = org?.po_counter || 1000
  await db.from('organizations').update({ po_counter: counter + 1 }).eq('id', proposal.org_id)

  const { data: order, error } = await db.from('manufacturer_orders').insert({
    org_id: proposal.org_id, proposal_id: proposalId, order_number: `ORD-${counter}`, vendor_name: proposal.company || '',
    status: 'Draft', ship_to_address: shipTo || null,
    ...(proposal.shipping_method ? { shipping_method: proposal.shipping_method } : {}),
    total_cost: items.reduce((s, l) => s + (Number(l.customer_price_total) || 0), 0),
  }).select('id, order_number').single()
  if (error) return { error: error.message }

  if (items.length) {
    const { error: iErr } = await db.from('manufacturer_order_items').insert(items.map(l => ({
      order_id: order.id, item_name: l.item_name, part_number_sku: l.part_number_sku, quantity: l.quantity, unit: l.unit,
      your_cost_unit: l.customer_price_unit, total_cost: l.customer_price_total || 0, received_qty: 0, status: 'Pending',
    })))
    if (iErr) return { order, created: true, error: `Order ${order.order_number} created but items not added: ${iErr.message}` }
  }
  return { order, created: true }
}
