// Link previews under a message: the page's title, a line about it, its picture
// and its site. Only for a message with one or two links (a bot's list of ten links stays a list).
// Pages are fetched once, in the background and one at a time (link-titles.server.ts fetchPreview:
// public addresses only); the message shows its card from the next refresh. Server only.
import { notify } from './bus.server'
import { stmt } from './db.server'
import { fetchPreview, viaNocha } from './link-titles.server'
import type { PagePreview } from './link-titles.server'
import { links } from './markdown.server'
import { isPrivateLink } from '#/lib/link-title'

export type LinkPreview = PagePreview & { url: string }

/** A message with more links than this gets no previews. */
const MAX_PREVIEWED = 2
/** A page that gave nothing is tried again after this long. */
const RETRY_MS = 7 * 86_400_000

type Row = { url: string; ok: number; title: string | null; description: string | null; image: string | null; site: string | null; fetched_at: number }

const g = globalThis as unknown as { __nochaPreviewQueue?: Map<string, number>; __nochaPreviewRunning?: boolean }
/** Pages waiting to be fetched, each with a message that shows it (whose channel refreshes after). */
const queue = (g.__nochaPreviewQueue ??= new Map())

/** The links of a message that get a card: its http(s) links, when there are at most MAX_PREVIEWED. */
export function previewedLinks(md: string) {
  const all = links(md).map((l) => l.url)
  // Not one that may do something when it's opened (a password reset, an invitation).
  return all.length <= MAX_PREVIEWED ? all.filter((url) => !isPrivateLink(url)) : []
}

/**
 * A message's previews, from what's been fetched. A link not fetched yet (or due a retry) is queued,
 * and its card comes with a later refresh. `look` false: nothing is fetched (message-view.server.ts loadsWeb).
 */
export function previewsOf(messageId: number, md: string, fetcher = fetchPreview, look = true): LinkPreview[] {
  const urls = previewedLinks(md)
  if (!urls.length) return []
  const hidden = new Set(stmt('SELECT url FROM hidden_previews WHERE message_id = ?', true).all(messageId) as string[])
  return urls.flatMap((url) => (hidden.has(url) ? [] : (previewOfUrl(url, messageId, fetcher, look) ?? [])))
}

/** Takes a link's card off one message (or puts it back). The link stays in its text. */
export function setPreviewHidden(messageId: number, url: string, hidden: boolean) {
  const channel = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(messageId) as string | undefined
  if (!channel) throw new Error('No such message')
  if (hidden) stmt('INSERT OR IGNORE INTO hidden_previews (message_id, url) VALUES (?, ?)').run(messageId, url)
  else stmt('DELETE FROM hidden_previews WHERE message_id = ? AND url = ?').run(messageId, url)
  notify(channel)
}

/** One link's preview, if fetched; queued if not yet (or due a retry). `messageId`: whose channel refreshes. */
export function previewOfUrl(url: string, messageId: number, fetcher = fetchPreview, look = true): LinkPreview | null {
  const r = stmt('SELECT * FROM link_previews WHERE url = ?').get(url) as Row | undefined
  if (look && !isPrivateLink(url) && (!r || (!r.ok && Date.now() - r.fetched_at > RETRY_MS))) enqueue(url, messageId, fetcher)
  // Its picture through Nocha (api/img.ts), as every picture from the web.
  return r?.ok && r.title ? { url, title: r.title, description: r.description, image: r.image ? viaNocha(r.image) : null, site: r.site ?? '' } : null
}

/** Tests never fetch real pages unless they hand in their own fetcher. */
const FETCH_REAL = !process.env.VITEST

function enqueue(url: string, messageId: number, fetcher: typeof fetchPreview) {
  if (queue.has(url) || (fetcher === fetchPreview && !FETCH_REAL)) return
  queue.set(url, messageId)
  void drain(fetcher)
}

/** Fetches what's queued, one page at a time. */
export async function drain(fetcher = fetchPreview) {
  if (g.__nochaPreviewRunning) return
  g.__nochaPreviewRunning = true
  try {
    while (queue.size) {
      const [url, messageId] = queue.entries().next().value as [string, number]
      const p = await fetcher(url).catch(() => null)
      stmt(
        `INSERT INTO link_previews (url, ok, title, description, image, site, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET ok = excluded.ok, title = excluded.title, description = excluded.description,
           image = excluded.image, site = excluded.site, fetched_at = excluded.fetched_at`,
      ).run(url, p ? 1 : 0, p?.title ?? null, p?.description ?? null, p?.image ?? null, p?.site ?? null, Date.now())
      queue.delete(url)
      if (p) {
        const channel = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(messageId) as string | undefined
        if (channel) notify(channel)
      }
    }
  } finally {
    g.__nochaPreviewRunning = false
  }
}

/** Tests: whether anything is still waiting. */
export const pendingPreviews = () => queue.size + (g.__nochaPreviewRunning ? 1 : 0)
