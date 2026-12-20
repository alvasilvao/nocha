// Read later titles: the page's own title over the guess from the message.
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { links } from '#/server/markdown.server'
import { postMessage } from '#/server/messages.server'
import {
  backfillTitles,
  decodeEntities,
  dropSiteName,
  fetchTitle,
  fitsUrl,
  isPrivateAddress,
  refreshTitle,
  titleFromHtml,
  usable,
} from '#/server/link-titles.server'

describe('titleFromHtml', () => {
  it('prefers og:title, in either attribute order', () => {
    const html = `<head><title>Map | The Local</title>
      <meta content="Here&#x27;s how much tax you&rsquo;ll pay" property="og:title"></head>`
    expect(titleFromHtml(html, 'www.thelocal.se')).toBe('Here\'s how much tax you’ll pay')
  })

  it('falls back to twitter:title, then <title> without the site name', () => {
    expect(titleFromHtml(`<meta name="twitter:title" content='Tw title here'>`, 'x.com')).toBe('Tw title here')
    expect(titleFromHtml('<title>\n  Man arrested for attack on subway – Sweden Herald\n</title>', 'swedenherald.com')).toBe(
      'Man arrested for attack on subway',
    )
  })

  it('drops the site name from og:title too', () => {
    expect(titleFromHtml('<meta property="og:title" content="Man arrested for attack on subway | Sweden Herald">', 'swedenherald.com')).toBe(
      'Man arrested for attack on subway',
    )
  })

  it('keeps an ending that is not the site name', () => {
    expect(dropSiteName('Rust 2027 roadmap - Part 2', 'blog.rust-lang.org')).toBe('Rust 2027 roadmap - Part 2')
  })

  it('returns null with no title at all', () => {
    expect(titleFromHtml('<html><body>hi</body></html>', 'a.com')).toBeNull()
  })
})

describe('usable', () => {
  it('turns down bot walls, error pages and bare site names', () => {
    for (const t of ['Just a moment...', 'Attention Required! | Cloudflare', 'Before you continue to YouTube', 'YouTube', 'X', '404 Not Found', 'Home', 'abc', ''])
      expect(usable(t), t).toBe(false)
  })
  it('keeps real titles, even ones starting with a junk word', () => {
    for (const t of ['Error rates in LLM evals', 'X marks the spot: a treasure hunt', 'Home prices fall in Stockholm'])
      expect(usable(t), t).toBe(true)
  })
})

it('a section or home page title does not fit a URL that says what the page is', () => {
  const lucia = 'https://www.visitstockholm.com/events/lucia-concert-with-vocalhouse/2026-12-13/1400/1730/'
  expect(fitsUrl("Events in Stockholm - What's on?", lucia)).toBe(false)
  expect(fitsUrl('Lucia concert with Vocalhouse', lucia)).toBe(true)
  expect(fitsUrl('Anything at all', 'https://www.youtube.com/watch?v=abc')).toBe(true)
  expect(fitsUrl('Skåne homeowners pay more', 'https://x.se/article/skane-homeowners-vat')).toBe(true)
})

it('decodes entities', () => {
  expect(decodeEntities('A &amp; B &#8212; &quot;C&quot; &unknown;')).toBe('A & B — "C" &unknown;')
})

describe('isPrivateAddress', () => {
  it('covers loopback, LAN, link-local, the tailnet (CGNAT) and IPv6 equivalents', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '100.101.102.103', '0.0.0.0', '::1', 'fd7a:115c:a1e0::1', 'fe80::1', '::ffff:127.0.0.1'])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['93.184.216.34', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])
      expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('so such links are never fetched', async () => {
    for (const url of ['http://127.0.0.1/', 'http://localhost:3000/', 'https://nocha.tailnet-example.ts.net/', 'http://[::1]/', 'ftp://example.com/', 'not a url'])
      expect(await fetchTitle(url), url).toBeNull()
  })
})

describe('guessed titles (links())', () => {
  it('treat "▶ Watch …", "▶ video" and "read" as saying nothing', () => {
    const md = [
      'Arsenal 2–1 Chelsea: late winner at the Emirates',
      '[▶ Watch — Arsenal, 2:01](https://www.youtube.com/watch?v=a)',
      '',
      'Sweden local tax rates for 2027 by municipality [read](https://www.thelocal.se/x) · [▶ video](https://youtu.be/b)',
    ].join('\n')
    expect(links(md).map((l) => l.title)).toEqual([
      'Arsenal 2–1 Chelsea: late winner at the Emirates',
      'Sweden local tax rates for 2027 by municipality',
      'Sweden local tax rates for 2027 by municipality',
    ])
  })
})

describe('saved links', () => {
  const save = (url: string, title: string) => {
    const m = postMessage({ channel: 't-later', body: `[${title}](${url})` })
    db.prepare(`INSERT INTO saved (kind, message_id, channel_id, url, title, created_at) VALUES ('read', ?, 't-later', ?, ?, ?)`).run(
      m,
      url,
      title,
      Date.now(),
    )
  }
  const row = (url: string) =>
    db.prepare(`SELECT title, page_title, title_checked_at FROM saved WHERE url = ?`).get(url) as {
      title: string
      page_title: string | null
      title_checked_at: number | null
    }

  it('get the page title, keeping the guess when the lookup fails', async () => {
    save('https://a.example/1', 'guess one')
    save('https://a.example/2', 'guess two')
    await refreshTitle('https://a.example/1', async () => 'Real title')
    await refreshTitle('https://a.example/2', async () => null)
    expect(row('https://a.example/1')).toMatchObject({ title: 'guess one', page_title: 'Real title' })
    expect(row('https://a.example/2')).toMatchObject({ title: 'guess two', page_title: null })
    expect(row('https://a.example/2').title_checked_at).not.toBeNull()
  })

  it('are backfilled once: links already looked up are skipped', async () => {
    save('https://a.example/3', 'guess three')
    const asked: string[] = []
    await backfillTitles(async (u) => (asked.push(u), `Title of ${u}`))
    expect(asked).toEqual(['https://a.example/3'])
    expect(row('https://a.example/3').page_title).toBe('Title of https://a.example/3')
  })
})

describe('link fetching safety', () => {
  it('sees IPv4 addresses written inside IPv6, NAT64 and 6to4', () => {
    for (const ip of ['::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:c0a8:101', '::7f00:1', '::127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::1'])
      expect(isPrivateAddress(ip), ip).toBe(true)
    expect(isPrivateAddress('::ffff:5db8:d822'), '93.184.216.34').toBe(false)
  })

  it('refuses those in links', async () => {
    for (const url of ['http://[::ffff:127.0.0.1]:6379/', 'http://[::ffff:a9fe:a9fe]/', 'http://[64:ff9b::7f00:1]/'])
      expect(await fetchTitle(url), url).toBeNull()
  })

  it('reads a page of unclosed tags in linear time', () => {
    for (const junk of ['<meta '.repeat(90_000), '<title>' + 'x'.repeat(500_000), '<title '.repeat(90_000)]) {
      const t = Date.now()
      expect(titleFromHtml(junk, 'a.com')).toBeNull()
      expect(Date.now() - t).toBeLessThan(500)
    }
  })

  it('still reads ordinary pages', () => {
    expect(titleFromHtml('<META PROPERTY="og:title" CONTENT="An Ordinary Headline"><title>x</title>', 'a.com')).toBe('An Ordinary Headline')
    expect(titleFromHtml('<title lang="en">A Plain &amp; Simple Title</TITLE>', 'a.com')).toBe('A Plain & Simple Title')
  })
})
