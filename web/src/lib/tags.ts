// Tags, as in Obsidian: `#idea` or `#sport/cycling` in the text, or `tags:` in the frontmatter
// (`tags: [idea, sport/cycling]`, `tags: idea, cycling`, or a `- idea` list under it). In the text a
// tag starts a line or follows a space or `(`, holds letters, digits, `_`, `-` and `/`, and isn't only
// digits (`#1` is not a tag). Not in code, nor inside [[links]] or [text](urls). Tags are the same
// whatever their case (#Idea is #idea); the first spelling met is the one shown. A tag with `/` is
// nested: a note tagged #sport/cycling is also under #sport. Runs in the page and on the server;
// lib/tags.py is the same for the jobs' scripts (the same cases test both: tests/same-rules.json).

/** A tag's body: what follows the #. */
const BODY = '[\\p{L}\\p{N}_/-]*[\\p{L}_/-][\\p{L}\\p{N}_/-]*'
/** An inline tag: group 1 is what's before it (a line start, space or `(`), group 2 its name. */
export const INLINE_TAG = new RegExp(`(^|[\\s(])#(${BODY})`, 'gmu')
const WHOLE = new RegExp(`^${BODY}$`, 'u')

const CODE = /```[\s\S]*?```|`[^`\n]*`/g
const LINKS = /!?\[\[[^\]\n]*\]\]|\]\([^)\n]*\)/g

/** A tag name without its #, slashes trimmed (`#a/b/` → `a/b`), or null if it isn't one. */
export function cleanTag(raw: string) {
  const t = raw.trim().replace(/^#/, '').replace(/^\/+|\/+$/g, '')
  return t && WHOLE.test(t) && !t.includes('//') ? t : null
}

/** How tags compare: case aside. */
export const tagKey = (tag: string) => tag.toLowerCase()

/** The tags in the frontmatter's `tags:` (or `tag:`). */
export function frontmatterTags(frontmatter: string) {
  const out: string[] = []
  const lines = frontmatter.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = /^(tags?)\s*:\s*(.*)$/i.exec(lines[i])
    if (!m) continue
    const value = m[2].trim()
    if (value) {
      // [a, b] or a, b (or a b, as Obsidian also reads it)
      for (const p of value.replace(/^\[|\]$/g, '').split(/[,\s]+/)) {
        const t = cleanTag(p.replace(/^["']|["']$/g, ''))
        if (t) out.push(t)
      }
    } else {
      for (let j = i + 1; j < lines.length; j++) {
        const item = /^\s*-\s+(.*)$/.exec(lines[j])
        if (!item) {
          if (lines[j].trim()) break
          continue
        }
        const t = cleanTag(item[1].trim().replace(/^["']|["']$/g, ''))
        if (t) out.push(t)
      }
    }
  }
  return out
}

/** The tags written in a text (no frontmatter here), each with where its # is. */
export function inlineTags(text: string): { tag: string; at: number }[] {
  // Code and links blanked out (same length), so positions still match the text.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const plain = text.replace(CODE, blank).replace(LINKS, blank)
  const out: { tag: string; at: number }[] = []
  for (const m of plain.matchAll(INLINE_TAG)) {
    const tag = cleanTag(m[2])
    if (tag) out.push({ tag, at: m.index + m[1].length })
  }
  return out
}

/** Frontmatter at the top (between --- lines): not part of a note's text for previews, search and counting words. */
export function splitFrontmatter(body: string) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(body)
  return m ? { frontmatter: m[1], content: body.slice(m[0].length) } : { frontmatter: null, content: body }
}

/** A note's tags: the frontmatter's, then the text's, each once (by tagKey), as first written. */
export function tagsOf(body: string) {
  const { frontmatter, content } = splitFrontmatter(body)
  const seen = new Map<string, string>()
  const all = [...(frontmatter ? frontmatterTags(frontmatter) : []), ...inlineTags(content).map((t) => t.tag)]
  for (const t of all) if (!seen.has(tagKey(t))) seen.set(tagKey(t), t)
  return [...seen.values()]
}

/** Whether a note tagged `tag` is under `want`: the same tag, or nested in it (#sport/cycling under #sport). */
export const isUnder = (tag: string, want: string) => {
  const a = tagKey(tag)
  const b = tagKey(want)
  return a === b || a.startsWith(b + '/')
}

/** A tag's page: /tags/sport/cycling (each part URL-encoded, the case as written). */
export const tagPath = (tag: string) => '/tags/' + tag.split('/').map(encodeURIComponent).join('/')

/** The tag whose page is at an address, or null if it isn't one's. */
export function tagAt(pathname: string): string | null {
  if (!pathname.startsWith('/tags/')) return null
  try {
    return cleanTag(decodeURIComponent(pathname.slice('/tags/'.length)))
  } catch {
    return null
  }
}

const SIDE = 'tag:'
/** ?side for a tag, and back: '' if what's named isn't a tag; null: it's something else's. */
export const tagSide = (tag: string) => SIDE + tag
export const sideTag = (side: string) => (side.startsWith(SIDE) ? (cleanTag(side.slice(SIDE.length)) ?? '') : null)
