// What another app shared (Android's share sheet: the manifest's share_target, routes/share.tsx), as
// the words to keep and, when it's just a link, that link.

export type Shared = {
  /** All of it: the title, the text and the address, each once. */
  text: string
  /** Set when what was shared is a link (at most with its title): it can go on Read later. */
  link: { url: string; title: string } | null
}

/** The most text saved in one go (functions/voice.ts): the rest is dropped. */
export const MAX_CAPTURE = 100_000
/** Longer than the box shows at once: its length is said, as any site can link here with text filled in. */
const LONG = 1000

/** What to say about how long the text is; null when it's all in sight. */
export function lengthNote(text: string): string | null {
  const n = text.trim().length
  if (n <= LONG) return null
  const said = `${n.toLocaleString('en')} characters`
  return n > MAX_CAPTURE ? `${said}: only the first ${MAX_CAPTURE.toLocaleString('en')} will be saved` : said
}

const URL_RE = /https?:\/\/[^\s<>"]+/g

/** The address in what was typed or pasted on Read later: with or without https://, words around it dropped. Null: none, or more than one. */
export function readTyped(text: string): string | null {
  const t = text.trim().replace(/https?:\/\//gi, (s) => s.toLowerCase())
  const urls = new Set(t.match(URL_RE) ?? [])
  if (urls.size > 1) return null
  const [url = /\s/.test(t) ? '' : `https://${t}`] = urls
  try {
    const u = new URL(url)
    // Without https:// it has to look like a site: name.tld, and no a@b.com.
    if (urls.size === 0 && (u.username || !/\.[^.\d][^.]+$/.test(u.hostname))) return null
    return url
  } catch {
    return null
  }
}

/**
 * What /share was opened with: /share#text=… (and title=, url=), after the # so it never leaves the device
 * and has no size limit of Nocha's (a server refuses an address over 16 KB). After a ? it still works: a
 * Shortcut made before, or Android's share sheet, where the service worker isn't there to move it (public/sw.js).
 */
export function readShareAddress(href: string): Shared {
  const u = new URL(href)
  const q = new URLSearchParams(u.hash.slice(1) || u.search)
  const selection = q.get('selection')?.trim()
  if (selection) return { text: [selection, q.get('url')].filter(Boolean).join('\n'), link: null }
  return readShared({ title: q.get('title'), text: q.get('text'), url: q.get('url') })
}

export function readShared(p: { title?: string | null; text?: string | null; url?: string | null }): Shared {
  const title = (p.title ?? '').trim()
  const body = (p.text ?? '').trim()
  const address = (p.url ?? '').trim()
  // Android apps mostly put the address in the text, not in url.
  const urls = new Set([address, ...(body.match(URL_RE) ?? [])].filter((u) => /^https?:\/\/\S+$/.test(u)))
  const parts: string[] = []
  for (const part of [title, body, address]) if (part && !parts.some((q) => q.includes(part))) parts.push(part)
  // What's left of the text without the link: nothing, or the title again.
  const [url] = urls
  const rest = url ? body.replace(url, '').trim() : body
  const link = urls.size === 1 && (!rest || rest === title) ? { url, title: title === url ? '' : title } : null
  return { text: parts.join('\n'), link }
}
