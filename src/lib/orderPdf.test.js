import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabase', () => ({ supabase: {} }))
const { buildOrderPdf } = await import('./orderPdf')

describe('buildOrderPdf', () => {
  it('builds a branded, price-free PDF with tracking and spec links', async () => {
    const order = {
      order_number: 'ORD-12', status: 'Shipped', created_at: '2026-12-01T10:00:00Z', actual_ship_date: '2026-12-10',
      ship_to_address: '123 Main St, Nashville, TN', shipping_method: 'UPS Ground', customer_notes: 'Ships in 2 boxes.',
      tracking_numbers: [{ id: 'u', carrier: 'UPS', number: '1Z999AA10123456784' }, { id: 'f', carrier: 'FedEx', number: '123456789012' }, { carrier: 'Other', number: 'PRO-5', url: 'javascript:alert(1)' }],
      manufacturer_order_items: [
        { item_name: 'Door Controller', part_number_sku: 'AC-1', quantity: 2, unit: 'ea', received_qty: 2, total_cost: 4321.87 },
        { item_name: 'Reader', part_number_sku: 'RD-1', quantity: 4, unit: 'ea', received_qty: 0, total_cost: 8765.43, tracking_id: 'f' },
      ],
    }
    const specMap = new Map([['ac-1', 'https://example.com/ac1.pdf']])
    const doc = await buildOrderPdf({ order, proposal: { company: 'Acme', client_name: 'Pat', quote_number: 'Q-1', rep_name: 'Sam' }, brand: { companyName: 'MyCo', primaryColor: '#123456' }, specMap })
    const out = doc.output()
    expect(out).toContain('https://www.ups.com/track?tracknum=1Z999AA10123456784')
    expect(out).toContain('https://example.com/ac1.pdf')
    expect(out).toContain('https://www.fedex.com/fedextrack/?trknbr=123456789012')
    expect(out).toContain('(Tracking)')
    expect(out).not.toContain('javascript:')
    expect(out).not.toMatch(/4,?321\.87/)   // no prices
    expect(out).not.toMatch(/8,?765\.43/)
    expect(out).not.toContain('UPS Ground')     // tracking shows how it shipped; requested method left off
  })
  it('shows requested shipping before anything ships', async () => {
    const doc = await buildOrderPdf({ order: { order_number: 'ORD-13', status: 'Draft', shipping_method: 'Freight', manufacturer_order_items: [] }, proposal: null, brand: { companyName: 'MyCo' } })
    const out = doc.output()
    expect(out).toContain('REQUESTED SHIPPING')
    expect(out).toContain('(Freight)')
  })
})
