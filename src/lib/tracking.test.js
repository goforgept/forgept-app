import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabase', () => ({ supabase: {} }))
const { guessCarrier, trackingUrl, normalizeTracking, readTracking, cleanTrackingNumber, trackingForItem, trackingLabel } = await import('./tracking')

describe('tracking', () => {
  it('guesses carriers from the number', () => {
    expect(guessCarrier('1Z999AA10123456784')).toBe('UPS')
    expect(guessCarrier('9400 1000 0000 0000 0000 00')).toBe('USPS')
    expect(guessCarrier('123456789012')).toBe('FedEx')
    expect(guessCarrier('1234567890')).toBe('DHL')
    expect(guessCarrier('ABC-123', 'FedEx Ground')).toBe('FedEx')
    expect(guessCarrier('ABC-123')).toBe('Other')
  })
  it('builds carrier links from the number only', () => {
    expect(trackingUrl({ carrier: 'UPS', number: '1Z999AA10123456784' })).toBe('https://www.ups.com/track?tracknum=1Z999AA10123456784')
    expect(trackingUrl({ carrier: 'FedEx', number: '1234 5678 9012' })).toBe('https://www.fedex.com/fedextrack/?trknbr=123456789012')
    expect(cleanTrackingNumber('"><script>')).toBe('script')
    expect(trackingUrl({ carrier: 'Other', number: 'X1', url: 'javascript:alert(1)' })).toBeNull()
    expect(trackingUrl({ carrier: 'Other', number: 'X1', url: 'https://track.freightco.com/X1' })).toBe('https://track.freightco.com/X1')
    expect(trackingUrl({ carrier: 'UPS', number: '' })).toBeNull()
  })
  it('normalizes for saving', () => {
    expect(normalizeTracking([
      { carrier: 'UPS', number: ' 1Z999AA10123456784 ' },
      { carrier: 'Other', number: 'PRO-55', url: 'freightco.com/t/55' },
      { carrier: 'Other', number: 'PRO-56', url: 'javascript:alert(1)' },
      { carrier: 'Bogus', number: '' },
    ]).map(({ id, ...rest }) => { expect(id).toBeTruthy(); return rest })).toEqual([
      { carrier: 'UPS', number: '1Z999AA10123456784' },
      { carrier: 'Other', number: 'PRO-55', url: 'https://freightco.com/t/55' },
      { carrier: 'Other', number: 'PRO-56' },
    ])
    expect(normalizeTracking([{ id: 'keep', carrier: 'UPS', number: '1Z1' }])[0].id).toBe('keep')
  })
  it('reads the old single field', () => {
    expect(readTracking({ tracking_number: '1Z999AA10123456784' })).toEqual([{ id: 't0', carrier: 'UPS', number: '1Z999AA10123456784' }])
    expect(readTracking({ tracking_numbers: [{ carrier: 'DHL', number: '1234567890' }], tracking_number: 'x' })).toEqual([{ id: 't0', carrier: 'DHL', number: '1234567890' }])
    expect(readTracking({})).toEqual([])
  })
  it('finds an item\'s tracking', () => {
    const order = { tracking_numbers: [{ id: 'a', carrier: 'UPS', number: '1Z999AA10123456784' }, { id: 'b', carrier: 'FedEx', number: '123456789012' }] }
    expect(trackingForItem(order, { tracking_id: 'b' }).carrier).toBe('FedEx')
    expect(trackingForItem(order, { tracking_id: 'gone' })).toBeNull()
    expect(trackingForItem(order, {})).toBeNull()
    expect(trackingLabel({ carrier: 'UPS', number: '1Z999AA10123456784' })).toBe('UPS 1Z999AA1…6784')
  })
})
