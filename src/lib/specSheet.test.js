import { describe, it, expect, vi } from 'vitest'
vi.mock('../supabase', () => ({ supabase: {} }))
const { parseSpecUrl, safeSpecUrl, specDomain, pdfPartCell, pdfLinkHook } = await import('./specSheet')

describe('parseSpecUrl', () => {
  it('accepts normal web links', () => {
    expect(parseSpecUrl('https://www.axis.com/dam/spec.pdf').url).toBe('https://www.axis.com/dam/spec.pdf')
    expect(parseSpecUrl('http://example.com/a?b=1#c').url).toBe('http://example.com/a?b=1#c')
    expect(parseSpecUrl('  HTTPS://Example.com/X.pdf ').url).toBe('https://example.com/X.pdf')
  })
  it('adds https:// when left off', () => {
    expect(parseSpecUrl('axis.com/spec.pdf').url).toBe('https://axis.com/spec.pdf')
  })
  it('blank is allowed (no link)', () => {
    expect(parseSpecUrl('')).toEqual({ url: null })
    expect(parseSpecUrl(null)).toEqual({ url: null })
  })
  it('rejects code and non-web links', () => {
    for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'file:///etc/passwd', 'ftp://example.com/x', 'mailto:a@b.com']) {
      expect(parseSpecUrl(bad).error, bad).toBeTruthy()
    }
  })
  it('rejects hidden credentials, bare IPs, localhost, junk', () => {
    for (const bad of ['https://user:pass@example.com/x', 'https://evil.com@example.com', 'https://127.0.0.1/x', 'http://localhost/x', 'https://exa mple.com', 'https://example.com/"onmouseover', 'not a link', 'https://' + 'a'.repeat(2100) + '.com']) {
      expect(parseSpecUrl(bad).error, bad).toBeTruthy()
    }
  })
})

describe('safeSpecUrl / specDomain', () => {
  it('only passes stored http(s) links, never adds a scheme', () => {
    expect(safeSpecUrl('https://axis.com/x.pdf')).toBe('https://axis.com/x.pdf')
    expect(safeSpecUrl('axis.com/x.pdf')).toBeNull()
    expect(safeSpecUrl('javascript:alert(1)')).toBeNull()
    expect(safeSpecUrl(null)).toBeNull()
  })
  it('shows the domain', () => {
    expect(specDomain('https://www.axis.com/x.pdf')).toBe('axis.com')
    expect(specDomain('javascript:alert(1)')).toBe('')
  })
})

describe('PDF helpers', () => {
  it('links only safe cells', () => {
    expect(pdfPartCell('AX-1', 'https://axis.com/x.pdf')).toMatchObject({ content: 'AX-1', specUrl: 'https://axis.com/x.pdf' })
    expect(pdfPartCell('AX-1', 'javascript:alert(1)')).toBe('AX-1')
    expect(pdfPartCell('AX-1', null)).toBe('AX-1')
    const doc = { link: vi.fn() }
    const hook = pdfLinkHook(doc)
    hook({ section: 'body', cell: { x: 1, y: 2, width: 3, height: 4, raw: { specUrl: 'https://axis.com/x.pdf' } } })
    hook({ section: 'head', cell: { x: 1, y: 2, width: 3, height: 4, raw: { specUrl: 'https://axis.com/x.pdf' } } })
    hook({ section: 'body', cell: { x: 1, y: 2, width: 3, height: 4, raw: 'AX-2' } })
    expect(doc.link).toHaveBeenCalledTimes(1)
    expect(doc.link).toHaveBeenCalledWith(1, 2, 3, 4, { url: 'https://axis.com/x.pdf' })
  })
})
