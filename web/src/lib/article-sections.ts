// A saved article's links to its own sections ("In this article"): they go there, not to the website. The page's own marks
// for its sections aren't kept in the note, so a link is matched to a heading by its words, or by its address's #.

const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z]+;|&#\w+;/gi, ' ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

/** An address without its #, the same with or without www and a last slash. */
const pageOf = (u: URL) => `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`

/** `html`: the article as server/markdown.server.ts renders it. A link with no heading found stays the website's. */
export function linkSections(html: string, articleUrl: string) {
  const page = pageOf(new URL(articleUrl))
  const names = new Set<string>()
  for (const [, , inner] of html.matchAll(/<h([1-6])>([\s\S]*?)<\/h\1>/g)) names.add(words(inner))
  names.delete('')
  const linked = new Set<string>()
  const out = html.replace(/<a href="([^"]*#[^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (all: string, href: string, rest: string, text: string) => {
    let hash: string
    try {
      const url = new URL(href.replace(/&amp;/g, '&'))
      if (pageOf(url) !== page) return all
      hash = decodeURIComponent(url.hash.slice(1))
    } catch {
      return all
    }
    const name = [words(text), words(hash)].find((n) => names.has(n))
    if (!name) return all
    linked.add(name)
    return `<a href="${href}" class="section-link" data-section="${name}"${rest}>${text}</a>`
  })
  // The first of two headings with the same words.
  return out.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (all: string, level: string, inner: string) => {
    const name = words(inner)
    return linked.delete(name) ? `<h${level} data-heading="${name}">${inner}</h${level}>` : all
  })
}
