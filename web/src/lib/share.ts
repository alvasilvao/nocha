// What another app shared (Android's share sheet: the manifest's share_target, routes/share.tsx), as
// the words to keep and, when it's just a link, that link.

export type Shared = {
  /** All of it: the title, the text and the address, each once. */
  text: string
  /** Set when what was shared is a link (at most with its title): it can go on Read later. */
  link: { url: string; title: string } | null
}

const URL_RE = /https?:\/\/[^\s<>"]+/g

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
