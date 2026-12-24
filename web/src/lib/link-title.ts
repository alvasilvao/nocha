// A bare address in what's written gets a name: `https://…` becomes `[the page's title](https://…)`, ordinary
// markdown in the note. On a paste (lib/paste-link.ts) and in what's jotted down or shared
// (server/link-titles.server.ts titleLinks). Shared by the server and the page.

type Bare = { from: number; to: number; url: string }

/** The addresses in a text that aren't in a link, `<…>`, quotes or code already. */
export function bareUrls(text: string): Bare[] {
  const out: Bare[] = []
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const from = m.index
    if (/[<["'=\w/]$|\]\($/.test(text.slice(Math.max(0, from - 2), from)) || m[0].includes('](')) continue
    const line = text.slice(text.lastIndexOf('\n', from - 1) + 1, from)
    if ((line.match(/`/g)?.length ?? 0) % 2 || /\[[^\]]*$/.test(line)) continue
    const url = trimEnd(m[0])
    out.push({ from, to: from + url.length, url })
  }
  return out
}

/** Without the punctuation of the sentence it's in; a `)` stays when the address opened it. */
function trimEnd(url: string) {
  for (;;) {
    const last = url[url.length - 1]
    const extra = /[.,;:!?'*\]}`]/.test(last) || (last === ')' && url.split(')').length > url.split('(').length)
    if (!extra) return url
    url = url.slice(0, -1)
  }
}

/** The address, when that's all that was pasted. */
export function onlyUrl(text: string): string | null {
  const t = text.trim()
  const [one] = bareUrls(t)
  return one?.url === t && URL.canParse(t) ? t : null
}

/** `[title](url)`. A title is a stranger's text: nothing in it may be markdown or a #tag. */
export function linkMarkdown(title: string, url: string) {
  const name = title
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/[\\`*<>]|==|~~/g, '')
    .replace(/\|/g, '–')
    .replace(/(^|[\s(])#+(?=\S)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return name ? `[${name}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : url
}

/** What to change to name `url` in the text: the bare one nearest to `near`; null if it's gone. */
export function titleEdit(text: string, url: string, title: string, near: number) {
  const [hit] = bareUrls(text)
    .filter((b) => b.url === url)
    .sort((a, b) => Math.abs(a.from - near) - Math.abs(b.from - near))
  return hit ? { from: hit.from, to: hit.to, insert: linkMarkdown(title, url) } : null
}

// ── What an address says ─────────────────────────────────────────────────────────────────

const FILLER = new Set(['with', 'from', 'that', 'this', 'your', 'what', 'here', 'have', 'will', 'about', 'into', 'their', 'there', 'when', 'were', 'they'])

/** The words that say something: four letters or more, no accents. */
export const words = (s: string) =>
  new Set((s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/\p{L}{4,}/gu) ?? []).filter((w) => !FILLER.has(w)))

function segments(url: string) {
  try {
    return decodeURIComponent(new URL(url).pathname).split('/')
  } catch {
    return []
  }
}

/** The words of the path's most wordy segment (the slug, not the "/events/" section). */
export const slugWords = (url: string) =>
  segments(url)
    .map((seg) => words(seg.replace(/[-_.+]/g, ' ')))
    .reduce((a, b) => (b.size > a.size ? b : a), new Set<string>())

/** ".../harry-potter-and-the-economists-nightmare" → "Harry potter and the economists nightmare"; null without such a slug. */
export function slugTitle(url: string): string | null {
  for (const seg of segments(url).reverse()) {
    const parts = seg.replace(/\.[a-z]{2,5}$/i, '').split(/[-_+ ]+/).filter(Boolean)
    // An id at either end isn't part of the name.
    while (parts.length && /\d/.test(parts[parts.length - 1]) && !/^(19|20)\d\d$/.test(parts[parts.length - 1])) parts.pop()
    while (parts.length && /\d{5,}/.test(parts[0])) parts.shift()
    const named = parts.filter((p) => /^\p{L}+$/u.test(p))
    if (named.length < 3 || named.length < parts.length * 0.6 || parts.some((p) => p.length > 25)) continue
    const t = parts.join(' ')
    return t[0].toUpperCase() + t.slice(1)
  }
  return null
}

const near = (a: string, b: string) => a.startsWith(b) || b.startsWith(a)

/** The words right before an address when they're its page's title, as apps share it ("Title https://…"). */
export function titleBefore(before: string, url: string, title?: string | null): string | null {
  const line = before.trimEnd().split('\n').pop()!.replace(/[\s:|–—-]+$/, '').trim()
  if (!line) return null
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  if (title && letters(line) === letters(title)) return line
  const slug = [...slugWords(url)]
  const said = [...words(line)]
  const covered = slug.filter((w) => said.some((s) => near(s, w)))
  return said.length >= 3 && said.every((s) => slug.some((w) => near(s, w))) && covered.length >= slug.length * 0.6 ? line : null
}

/** An address that may do something, or let someone in, when opened (sign-in, reset, invite): never fetched. */
export function isPrivateLink(url: string) {
  try {
    const u = new URL(url)
    return (
      !!u.username ||
      u.pathname.split('/').some((s) => /^(log-?in|sign-?in|auth|oauth2?|reset|reset-password|password|verify|confirm|activate|magic|magic-link|invite|invitation|join|unsubscribe|sso)$/i.test(s)) ||
      [...u.searchParams.keys()].some((k) => /token|secret|passw|signature|^(sig|code|otp|key|auth|api_?key|ticket|invite)$/i.test(k))
    )
  } catch {
    return true
  }
}
