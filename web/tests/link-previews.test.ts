// Link previews (server/link-previews.server.ts, link-titles.server.ts previewFromHtml): read from the
// page, fetched once in the background, only for messages with one or two links.
import { describe, expect, it } from 'vitest'
import { previewFromHtml } from '#/server/link-titles.server'
import { drain, pendingPreviews, previewOfUrl, previewedLinks, previewsOf, setPreviewHidden } from '#/server/link-previews.server'
import { links, shortUrl } from '#/server/markdown.server'
import { postMessage } from '#/server/messages.server'

describe('previewFromHtml', () => {
  it('reads og: title, description, picture and site', () => {
    const html = `<head><meta property="og:title" content="Arsenal beat Chelsea 3–2">
      <meta property="og:description" content="A late winner at the Emirates.">
      <meta property="og:image" content="/img/match.jpg"><meta property="og:site_name" content="BBC Sport"></head>`
    expect(previewFromHtml(html, 'https://www.bbc.com/sport/football/1')).toEqual({
      title: 'Arsenal beat Chelsea 3–2',
      description: 'A late winner at the Emirates.',
      image: 'https://www.bbc.com/img/match.jpg',
      site: 'BBC Sport',
    })
  })

  it('falls back to <title>, the description meta and the host; no picture that isn’t http(s)', () => {
    const html = `<title>How to bake bread at home</title><meta name="description" content="Flour, water, salt.">
      <meta property="og:image" content="javascript:alert(1)">`
    expect(previewFromHtml(html, 'https://www.example.org/bread')).toEqual({
      title: 'How to bake bread at home',
      description: 'Flour, water, salt.',
      image: null,
      site: 'example.org',
    })
    expect(previewFromHtml('<title>Just a moment...</title>', 'https://x.com/a')).toBeNull()
  })
})

describe('shortUrl', () => {
  it('says when the address is cut', () => {
    expect(shortUrl('https://www.youtube.com/watch?v=1')).toBe('youtube.com/watch')
    expect(shortUrl('https://github.com/alvasilvao/nocha/compare/v0.2.1...v0.3.0')).toBe('github.com/alvasilvao/nocha/compar…')
  })
})

describe('previews of messages', () => {
  it('a card taken off one post stays off it, not off others, and can come back', async () => {
    const fetcher = async () => ({ title: 'A page', description: null, image: null, site: 'h.example' })
    const body = 'See https://h.example/p'
    const one = postMessage({ channel: 'lp-hide', body })
    const two = postMessage({ channel: 'lp-hide', body })
    previewsOf(one, body, fetcher)
    while (pendingPreviews()) await drain(fetcher)
    setPreviewHidden(one, 'https://h.example/p', true)
    expect(previewsOf(one, body, fetcher)).toEqual([])
    expect(previewsOf(two, body, fetcher)).toHaveLength(1)
    setPreviewHidden(one, 'https://h.example/p', false)
    expect(previewsOf(one, body, fetcher)).toHaveLength(1)
  })

  it('only for one or two links', () => {
    expect(previewedLinks('See https://a.example/x')).toEqual(['https://a.example/x'])
    expect(previewedLinks('[a](https://a.example) [b](https://b.example) [c](https://c.example)')).toEqual([])
  })

  it('never opens a link that may do something: a reset, an invitation', async () => {
    const fetched: string[] = []
    const md = 'https://shop.example/reset-password?token=abc'
    expect(previewsOf(1, md, async (u) => (fetched.push(u), null))).toEqual([])
    expect(previewOfUrl(md, 1, async (u) => (fetched.push(u), null))).toBeNull()
    await new Promise((r) => setTimeout(r, 20))
    expect(fetched).toEqual([])
  })

  it('reads a message’s links once', () => {
    const md = 'Again https://a.example/once'
    expect(links(md).map((l) => l.url)).toEqual(['https://a.example/once'])
    expect(links(md)).toBe(links(md))
  })

  it('fetches each page once, then shows it', async () => {
    const asked: string[] = []
    const fetcher = async (url: string) => {
      asked.push(url)
      return url.includes('good') ? { title: 'A good page title', description: null, image: null, site: 'good.example' } : null
    }
    const body = 'Read [this](https://good.example/p) and https://bad.example/q'
    const id = postMessage({ channel: 'lp', body })
    expect(previewsOf(id, body, fetcher)).toEqual([])
    while (pendingPreviews()) await drain(fetcher)
    expect(previewsOf(id, body, fetcher)).toEqual([{ url: 'https://good.example/p', title: 'A good page title', description: null, image: null, site: 'good.example' }])
    // The page that gave nothing isn't asked again for a week.
    expect(asked.sort()).toEqual(['https://bad.example/q', 'https://good.example/p'])
  })
})

describe('a post from a job without the web', () => {
  it('has its links fetched by nobody', () => {
    const before = pendingPreviews()
    expect(previewsOf(1, 'https://example.com/never-looked-at', async () => null, false)).toEqual([])
    expect(pendingPreviews()).toEqual(before)
  })
})
