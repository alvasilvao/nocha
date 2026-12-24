// The smaller security follow-ups (2026-12-21): pictures from the web through Nocha, files sent in
// parts, PDFs shown in Chrome, and a render cache with a size cap.
import { describe, expect, it } from 'vitest'
import { byteRange, cspOf } from '#/routes/api/file.$'
import { fetchImage, viaNocha } from '#/server/link-titles.server'
import { renderMarkdown, renderedCache } from '#/server/markdown.server'
import { loadsWeb, savedState, toMessage } from '#/server/message-view.server'
import { channelMessages, postMessage } from '#/server/messages.server'
import { SECURITY_HEADERS } from '#/server/request-checks.server'

describe('pictures from the web', () => {
  it('go through Nocha, and the page loads pictures only from Nocha', () => {
    const html = renderMarkdown('![goal](https://example.com/goal.jpg?a=1&b=2)', { pictures: true })
    expect(html).toContain('src="/api/img?u=https%3A%2F%2Fexample.com%2Fgoal.jpg%3Fa%3D1%26b%3D2"')
    expect(SECURITY_HEADERS['content-security-policy']).toContain("img-src 'self' data: blob:")
    expect(viaNocha('/api/file/x.png')).toBe('/api/file/x.png')
  })
  it('wait for a tap where the text may be from a job without the web', () => {
    const md = '![goal](https://example.com/goal.jpg?a=1)'
    renderMarkdown(md, { pictures: true }) // kept apart in the cache
    const html = renderMarkdown(md)
    expect(html).not.toContain('<img')
    expect(html).toContain('data-src="/api/img?u=https%3A%2F%2Fexample.com%2Fgoal.jpg%3Fa%3D1"')
    expect(html).toContain('Show picture from example.com')
    expect(renderMarkdown('![a" onclick="x](https://example.com/a.png)')).not.toContain('" onclick="')
  })
  it('load by themselves only in a post from a run with the web, or one I wrote here', () => {
    const post = (author: string, meta: unknown, note_id: string | null = null) =>
      loadsWeb({ author, note_id, meta: meta === null ? null : JSON.stringify(meta) })
    expect(post('scout', { job: 'scout', web: true })).toBe(true)
    expect(post('scout', { job: 'scout', web: 'true' })).toBe(true) // bin/post's --meta
    expect(post('check-in', { job: 'check-in' })).toBe(false)
    expect(post('check-in', { web: 'false' })).toBe(false)
    expect(post('check-in', null)).toBe(false)
    expect(post('me', null)).toBe(true)
    expect(post('me', null, 'Daily/2026-12-24')).toBe(false) // a note jobs write in too
  })
  it('are asked for by no page of a post without the web, read back from the database', () => {
    const md = '![x](https://example.com/x.png)'
    const quiet = postMessage({ channel: 'quiet', body: md })
    const web = postMessage({ channel: 'quiet', body: md, meta: { web: true } })
    const shown = new Map(channelMessages('quiet').map(toMessage(savedState())).map((m) => [m.id, m.html]))
    expect(shown.get(quiet)).not.toContain('<img')
    expect(shown.get(web)).toContain('<img')
  })
  it('are never fetched from this machine or the tailnet', async () => {
    for (const u of ['http://127.0.0.1:8787/api/file/x.png', 'http://192.168.1.1/a.png', 'http://100.64.0.1/a.png', 'http://localhost/a.png', 'file:///etc/passwd'])
      expect(await fetchImage(u)).toBeNull()
  })
})

describe('a file in parts', () => {
  it('reads the ranges a player asks for', () => {
    expect(byteRange('bytes=0-1', 10)).toEqual({ start: 0, end: 1 })
    expect(byteRange('bytes=5-', 10)).toEqual({ start: 5, end: 9 })
    expect(byteRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 })
    expect(byteRange('bytes=8-100', 10)).toEqual({ start: 8, end: 9 })
    expect(byteRange('bytes=10-', 10)).toBe('unsatisfiable')
    expect(byteRange('bytes=0-1,4-5', 10)).toBeNull() // several: the whole file
    expect(byteRange('bytes=5-2', 10)).toBeNull()
    expect(byteRange('lines=1-2', 10)).toBeNull()
  })
  it('sandboxes all but PDFs, which Chrome only shows unsandboxed', () => {
    expect(cspOf('image/svg+xml')).toContain('sandbox')
    expect(cspOf('text/html')).toContain('sandbox')
    expect(cspOf('application/pdf')).not.toContain('sandbox')
    expect(cspOf('application/pdf')).toBe("frame-ancestors 'self'")
  })
})

describe('the render cache', () => {
  it("doesn't keep a huge post, and stays under its size cap", () => {
    const before = renderedCache().chars
    renderMarkdown('x'.repeat(1_200_000))
    expect(renderedCache().chars).toBe(before)
    for (let i = 0; i < 40; i++) renderMarkdown(`${i} ` + 'y'.repeat(900_000))
    expect(renderedCache().chars).toBeLessThanOrEqual(16_000_000)
  })
})
