// Read later titles from the page itself. Server only.
//
// A link saved to Read later first gets a title guessed from the message (markdown.server.ts links()),
// so saving is instant. Then the page is fetched in the background: its og:title (or <title>), or for
// YouTube the video's title from oEmbed. When that looks like a real title it's kept in saved.page_title,
// which the list shows in place of the guess. A failed or junk fetch keeps the guess.
//
// Only http(s) to public addresses: the server won't fetch a page on the tailnet or this machine.
import dnsCb from 'node:dns'
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { Readable } from 'node:stream'
import zlib from 'node:zlib'
import { db } from './db.server'
import { notify } from './bus.server'
import { bareUrls, isPrivateLink, linkMarkdown, slugTitle, slugWords, titleBefore, words } from '#/lib/link-title'

const TIMEOUT_MS = 8_000
const MAX_BYTES = 512 * 1024 // a <head> is in the first few KB; some sites put 300 KB of inline JS first
const MAX_REDIRECTS = 5
const MAX_TITLE = 140
const MAX_PAGE_BYTES = 3 * 1024 * 1024 // a whole article's page
const UA = 'Mozilla/5.0 (compatible; NochaLinkTitles/1.0)'

// ── Addresses ────────────────────────────────────────────────────────────────────────────

const NOT_PUBLIC = new net.BlockList()
const V4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
  '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4']
const V6 = ['::/96', '64:ff9b:1::/48', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8']
for (const [list, kind] of [[V4, 'ipv4'], [V6, 'ipv6']] as const)
  for (const n of list) NOT_PUBLIC.addSubnet(n.split('/')[0], Number(n.split('/')[1]), kind)

/** The IPv4 address an IPv6 one stands for (::ffff:127.0.0.1, or 64:ff9b::7f00:1, NAT64), however it's written. */
function v4Inside(ip: string): string | null {
  // URL writes it one way: lowercase hex, its zeros shortened.
  const m = /^(?:::ffff|64:ff9b:):(?:([0-9a-f]{1,4}):)?([0-9a-f]{1,4})$/.exec(new URL(`http://[${ip}]`).hostname.slice(1, -1))
  if (!m) return null
  const [hi, lo] = [parseInt(m[1] ?? '0', 16), parseInt(m[2], 16)]
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
}

/**
 * Loopback, private, link-local, CGNAT (the tailnet), multicast, documentation and the like: not fetched. The runs'
 * proxy goes by the same (is_public in lib/netproxy.py); the same cases test both: tests/same-rules.json.
 */
export function isPrivateAddress(address: string): boolean {
  const ip = address.split('%')[0] // fe80::1%eth0
  if (net.isIPv4(ip)) return NOT_PUBLIC.check(ip, 'ipv4')
  if (!net.isIPv6(ip)) return true
  const v4 = v4Inside(ip)
  return v4 ? NOT_PUBLIC.check(v4, 'ipv4') : NOT_PUBLIC.check(ip, 'ipv6')
}

/**
 * dns.lookup that refuses private addresses, given to each request as its `lookup`: the address
 * checked is the one connected to, so a name can't answer public to the check and private to the
 * connection (DNS rebinding).
 */
function publicLookup(host: string, options: dnsCb.LookupOptions, cb: (...args: unknown[]) => void) {
  dnsCb.lookup(host, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err)
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address)))
      return cb(Object.assign(new Error(`${host}: not a public address`), { code: 'ENOTFOUND' }))
    if (options.all) cb(null, addrs)
    else cb(null, addrs[0].address, addrs[0].family)
  })
}

/** One GET (no redirects followed), connecting only to public addresses; the body decompressed. */
function request(u: URL, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.get(u, { headers: { ...headers, 'accept-encoding': 'gzip, deflate, br' }, signal, lookup: publicLookup as never }, (res) => {
      const h = new Headers()
      for (const [k, v] of Object.entries(res.headers)) for (const x of [v ?? []].flat()) h.append(k, x)
      const status = res.statusCode ?? 0
      if (status < 200 || status > 599) {
        res.destroy()
        return reject(new Error(`status ${status}`))
      }
      const enc = h.get('content-encoding')?.trim().toLowerCase()
      const unzip =
        enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'br' ? zlib.createBrotliDecompress() : enc === 'deflate' ? zlib.createInflate() : null
      const stream = unzip ? res.pipe(unzip) : res
      if (unzip) res.on('error', (e) => unzip.destroy(e))
      const empty = status === 204 || status === 304 || status === 205
      if (empty) res.resume()
      const out = new Response(empty ? null : (Readable.toWeb(stream) as ReadableStream), { status, headers: h })
      Object.defineProperty(out, 'url', { value: u.href })
      resolve(out)
    })
    req.on('error', reject)
  })
}

async function publicUrl(raw: string): Promise<URL | null> {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.ts.net')) return null
  try {
    const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true })
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return null
  } catch {
    return null
  }
  return u
}

// ── Fetching ─────────────────────────────────────────────────────────────────────────────

/** GET, following redirects by hand so each hop is checked; null when refused or failed. */
async function get(raw: string, accept: string, signal: AbortSignal): Promise<Response | null> {
  let url = raw
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = await publicUrl(url)
    if (!u) return null
    const res = await request(u, { 'user-agent': UA, accept, 'accept-language': 'en;q=1, sv;q=0.8, es;q=0.6, *;q=0.3' }, signal)
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel().catch(() => {})
      url = new URL(loc, u).href
      continue
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return null
    }
    return res
  }
  return null
}

/** The first MAX_BYTES of a body, stopping early once </head> has gone by. */
async function head(res: Response): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  const ascii = new TextDecoder('latin1')
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
    if (/<\/head>|<body[\s>]/i.test(ascii.decode(value))) break
  }
  await reader.cancel().catch(() => {})
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out.subarray(0, Math.min(size, MAX_BYTES))
}

function decode(bytes: Uint8Array, contentType: string | null) {
  const sniff = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const charset =
    contentType?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    sniff.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

// ── Titles ───────────────────────────────────────────────────────────────────────────────

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•',
}

export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return NAMED[e.toLowerCase()] ?? m
  })

const clean = (s: string) => decodeEntities(s).replace(/\s+/g, ' ').trim()

/** Bot walls, consent pages, error pages and site names: not the page's title. */
const JUNK =
  /^(just a moment|attention required|access denied|page not found|40[34]\b|before you continue|are you a robot|robot check|security check|verify(ing)? you are (a )?human|one more step|subscribe to (read|continue)|sign in to|log ?in to)/i
const JUNK_WHOLE =
  /^(forbidden|not found|error|oops|sign in|log ?in|captcha|redirecting|loading|untitled|home|homepage|youtube|x|twitter|instagram|facebook|tiktok)\W*$/i

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** "Headline | The Local Sweden" → "Headline", when the end is the site's name. */
export function dropSiteName(title: string, host: string) {
  const site = letters(host.replace(/^www\./, '').split('.').slice(-2, -1)[0] ?? '')
  const m = title.match(/^(.{12,}?)\s+[|·–—-]\s+([^|·–—]{2,40})$/)
  if (!m || !site) return title
  const tail = letters(m[2])
  return tail.includes(site) || site.includes(tail) ? m[1] : title
}

function attr(tag: string, name: string) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(2).find((v) => v !== undefined)
}

/**
 * The <meta …> tags of a page, found in one pass. Not a /<meta\b[^>]*>/g match: on a page of
 * "<meta <meta <meta …" with no ">" that retries from each one to the end, minutes of blocked server.
 */
function metaTags(html: string): string[] {
  const out: string[] = []
  const open = /<meta\b/gi
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const end = html.indexOf('>', m.index)
    if (end < 0) break // no ">" after this one: none after it closes either
    out.push(html.slice(m.index, end + 1))
    open.lastIndex = end + 1
  }
  return out
}

/** The text of the page's <title>, found in one pass (see metaTags). */
function titleTag(html: string) {
  const open = /<title\b/i.exec(html)
  const gt = open ? html.indexOf('>', open.index) : -1
  if (gt < 0) return undefined
  const from = gt + 1
  const close = /<\/title>/gi
  close.lastIndex = from
  const end = close.exec(html)
  return end ? html.slice(from, end.index) : undefined
}

/** The title an HTML page gives itself: og:title, then twitter:title, then <title>. */
export function titleFromHtml(html: string, host: string, metas = metaTags(html)): string | null {
  for (const key of ['og:title', 'twitter:title']) {
    const tag = metas.find((t) => (attr(t, 'property') ?? attr(t, 'name'))?.toLowerCase() === key)
    const v = tag && attr(tag, 'content')
    if (v && clean(v)) return dropSiteName(clean(v), host)
  }
  const t = titleTag(html)
  return t && clean(t) ? dropSiteName(clean(t), host) : null
}

export function usable(title: string | null | undefined): title is string {
  if (!title) return false
  const t = title.trim()
  return t.length >= 4 && !JUNK.test(t) && !JUNK_WHOLE.test(t) && !/^https?:\/\//i.test(t)
}

/**
 * Whether a title fits a URL whose path spells out what it is ("/events/lucia-concert-with-vocalhouse"):
 * it shares a word with the path's most wordy segment (the slug, not the "/events/" section). Catches a
 * site answering with its section's or home page's title ("Events in Stockholm - What's on?").
 * A path with no such slug (ids, YouTube) proves nothing.
 */
export function fitsUrl(title: string, url: string) {
  const slug = slugWords(url)
  if (slug.size < 3) return true
  for (const w of words(title)) if (slug.has(w)) return true
  return false
}

const clip = (s: string) => (s.length > MAX_TITLE ? s.slice(0, MAX_TITLE - 1).trimEnd() + '…' : s)

const isYouTube = (u: URL) => /(^|\.)(youtube\.com|youtu\.be)$/i.test(u.hostname)

/** Whether an answer is a page (`like` its content type; unsaid, it is). One that isn't is let go of. */
async function isPage(res: Response, like: RegExp) {
  if (like.test(res.headers.get('content-type') ?? 'text/html')) return true
  await res.body?.cancel().catch(() => {})
  return false
}

/** A page's start, where its title and meta tags are, and the address it came from; null when it's no page. */
async function pageHead(url: string, signal: AbortSignal) {
  const res = await get(url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', signal)
  if (!res || !(await isPage(res, /html|xml/i))) return null
  return { html: decode(await head(res), res.headers.get('content-type')), url: res.url || url }
}

/** An answer's body, or null past `max` bytes. */
async function wholeBody(body: NonNullable<Response['body']>, max: number) {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > max) return null
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

/** The page's own title, or null when it can't be had or doesn't look like one. */
export async function fetchTitle(url: string): Promise<string | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const u = new URL(url)
    if (isYouTube(u)) {
      // YouTube shows a cookie-consent page to servers; oEmbed answers with the video's title.
      const res = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, 'application/json', signal)
      const title = res ? clean(String(((await res.json()) as { title?: unknown }).title ?? '')) : ''
      return usable(title) ? clip(title) : null
    }
    const page = await pageHead(url, signal)
    if (!page) return null
    const title = titleFromHtml(page.html, new URL(page.url).hostname)
    return usable(title) && fitsUrl(title, url) ? clip(title) : null
  } catch {
    return null
  }
}

/** A whole HTML page (public addresses only, as for titles), for its article; null if it can't be had. */
export async function fetchPage(url: string): Promise<{ html: string; url: string } | null> {
  try {
    const res = await get(url, 'text/html,application/xhtml+xml;q=0.9', AbortSignal.timeout(TIMEOUT_MS * 2))
    if (!res?.body || !(await isPage(res, /html/i))) return null
    const bytes = await wholeBody(res.body, MAX_PAGE_BYTES)
    return bytes && { html: decode(bytes, res.headers.get('content-type')), url: res.url || url }
  } catch {
    return null
  }
}

// ── Previews ─────────────────────────────────────────────────────────────────────────────

export type PagePreview = { title: string; description: string | null; image: string | null; site: string }

const MAX_DESCRIPTION = 220

/** A meta tag's content by property or name (og:image, twitter:image, description). */
function meta(metas: string[], keys: string[]) {
  for (const key of keys) {
    const tag = metas.find((t) => (attr(t, 'property') ?? attr(t, 'name'))?.toLowerCase() === key)
    const v = tag && attr(tag, 'content')
    if (v && clean(v)) return clean(v)
  }
  return null
}

/** An http(s) picture address, made absolute against the page; null for anything else. */
function pictureUrl(raw: string | null, base: string) {
  if (!raw) return null
  try {
    const u = new URL(raw, base)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

/** What a page says it is, from its HTML: title, description, picture and site name. Null without a usable title. */
export function previewFromHtml(html: string, pageUrl: string): PagePreview | null {
  const host = new URL(pageUrl).hostname
  const metas = metaTags(html)
  const title = titleFromHtml(html, host, metas)
  if (!usable(title)) return null
  const description = meta(metas, ['og:description', 'twitter:description', 'description'])
  return {
    title: clip(title),
    description: description && description !== title ? (description.length > MAX_DESCRIPTION ? description.slice(0, MAX_DESCRIPTION - 1).trimEnd() + '…' : description) : null,
    image: pictureUrl(meta(metas, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']), pageUrl),
    site: meta(metas, ['og:site_name']) ?? host.replace(/^www\./, ''),
  }
}

/** A page's preview, fetched (public addresses only, as for titles); null when it gives nothing usable. */
export async function fetchPreview(url: string): Promise<PagePreview | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const u = new URL(url)
    if (isYouTube(u)) {
      const res = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, 'application/json', signal)
      if (!res) return null
      const j = (await res.json()) as { title?: unknown; author_name?: unknown; thumbnail_url?: unknown }
      const title = clean(String(j.title ?? ''))
      if (!usable(title)) return null
      return {
        title: clip(title),
        description: typeof j.author_name === 'string' ? clean(j.author_name) : null,
        image: pictureUrl(typeof j.thumbnail_url === 'string' ? j.thumbnail_url : null, url),
        site: 'YouTube',
      }
    }
    const page = await pageHead(url, signal)
    const p = page && previewFromHtml(page.html, page.url)
    return p && fitsUrl(p.title, url) ? p : null
  } catch {
    return null
  }
}

// ── Names for bare links ─────────────────────────────────────────────────────────────────

/** A link's name: its page's title, or when the page can't be had (some sites turn servers away) what its address says. */
export async function titleFor(url: string, fetcher = fetchTitle): Promise<string | null> {
  return (isPrivateLink(url) ? null : await fetcher(url).catch(() => null)) ?? slugTitle(url)
}

/** More bare links than this in one go is a list: left as it is. */
const MAX_NAMED = 5
/** Saving what was jotted down waits this long for titles, then goes by the addresses. */
const NAME_WAIT_MS = 3000

/**
 * Bare links in what I jotted down or shared, named: `[title](url)`. The title an app shared along
 * ("Title https://…") becomes the link's own words, with nothing fetched.
 */
export async function titleLinks(text: string, fetcher = fetchTitle, wait = NAME_WAIT_MS): Promise<string> {
  const found = bareUrls(text)
  if (!found.length || found.length > MAX_NAMED) return text
  const named = await Promise.all(
    found.map(async ({ from, to, url }, i) => {
      const before = text.slice(found[i - 1]?.to ?? 0, from)
      const title =
        titleBefore(before, url) ??
        (await Promise.race([titleFor(url, fetcher), new Promise<string | null>((r) => setTimeout(() => r(slugTitle(url)), wait).unref())]))
      const said = titleBefore(before, url, title)
      return { from: said ? text.lastIndexOf(said, from - 1) : from, to, insert: title ? linkMarkdown(said ?? title, url) : url }
    }),
  )
  return named.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text)
}

// ── Saved links ──────────────────────────────────────────────────────────────────────────

const g = globalThis as unknown as { __nochaTitleFetches?: Set<string> }
const inFlight = (g.__nochaTitleFetches ??= new Set())

/** Fetches a saved link's page title and stores it (once per link; a failed try isn't repeated). */
export async function refreshTitle(url: string, fetcher = fetchTitle) {
  if (inFlight.has(url)) return
  inFlight.add(url)
  try {
    const title = await fetcher(url)
    const row = db
      .prepare(
        `UPDATE saved SET page_title = COALESCE(?, page_title), title_checked_at = ?
         WHERE kind = 'read' AND url = ? RETURNING channel_id`,
      )
      .get(title, Date.now(), url) as { channel_id: string | null } | undefined
    if (row && title) notify(row.channel_id ?? 'sidebar')
  } finally {
    inFlight.delete(url)
  }
}

/** Saved links never looked up (saved before this existed, or while Nocha was stopped mid-fetch). */
export async function backfillTitles(fetcher = fetchTitle) {
  const urls = db
    .prepare(`SELECT url FROM saved WHERE kind = 'read' AND url IS NOT NULL AND title_checked_at IS NULL ORDER BY id DESC`)
    .pluck()
    .all() as string[]
  for (const url of urls) await refreshTitle(url, fetcher) // one at a time: no burst at startup
}

// ── Calendars ────────────────────────────────────────────────────────────────────────────

const MAX_CALENDAR_BYTES = 20 * 1024 * 1024

/** An iCal file's text (server/outside-calendars.server.ts): public addresses only; null if it can't be had or is too big. */
export async function fetchCalendarText(url: string): Promise<string | null> {
  try {
    const res = await get(url, 'text/calendar,*/*;q=0.5', AbortSignal.timeout(TIMEOUT_MS * 2))
    if (!res?.body) return null
    const parts: Uint8Array[] = []
    let size = 0
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length
      if (size > MAX_CALENDAR_BYTES) return null
      parts.push(chunk)
    }
    return Buffer.concat(parts).toString('utf8')
  } catch {
    return null
  }
}

// ── Pictures ─────────────────────────────────────────────────────────────────────────────

/** The biggest picture fetched for a post (a photo in a brief, a preview's thumbnail). */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon)$/

/**
 * A picture from the web, fetched by Nocha (api/img.ts) so the site sees Nocha's request, not the
 * phone reading the post: public addresses only, as for titles; null if it isn't a picture or is too big.
 */
export async function fetchImage(url: string): Promise<{ type: string; bytes: Buffer } | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS * 2)
  try {
    const res = await get(url, 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8', signal)
    if (!res) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const said = Number(res.headers.get('content-length') ?? 0)
    if (!IMAGE_TYPES.test(type) || said > MAX_IMAGE_BYTES || !res.body) {
      await res.body?.cancel().catch(() => {})
      return null
    }
    const bytes = await wholeBody(res.body, MAX_IMAGE_BYTES)
    return bytes && { type, bytes }
  } catch {
    return null
  }
}

/** Where a post shows a picture from the web: through Nocha (api/img.ts). Other addresses as they are. */
export const viaNocha = (url: string) => (/^https?:\/\//i.test(url) ? `/api/img?u=${encodeURIComponent(url)}` : url)
