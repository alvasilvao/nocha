// The headers every answer gets (src/start.ts), but /api/file, which keeps its own sandboxed CSP.
import { describe, expect, it } from 'vitest'
import { SECURITY_HEADERS, securityHeadersFor } from '#/server/request-checks.server'

describe('securityHeadersFor', () => {
  it('gives pages and the API all of them', () => {
    for (const p of ['/', '/calendar', '/api/events', '/_serverFn/x'])
      expect(Object.fromEntries(securityHeadersFor(p))).toEqual(SECURITY_HEADERS)
    expect(SECURITY_HEADERS['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(SECURITY_HEADERS['x-frame-options']).toBe('DENY')
  })

  it("leaves /api/file's own headers alone", () => {
    expect(securityHeadersFor('/api/file/a.png')).toEqual([])
  })
})
