// A note's headings, for its outline (components/OutlineButton.tsx). Runs in the page and on the server.
import { stripBlockId } from '#/lib/blocks'
import { linkLabel } from '#/lib/note-links'

/** line: counted from 0. depth: how far in it goes, 0 for the note's highest level. */
export type Heading = { text: string; line: number; depth: number }

/** The headings as they read, in order; not what looks like one in the properties or in code. */
export function outlineOf(body: string): Heading[] {
  const lines = body.split('\n')
  let i = 0
  if (/^---\s*$/.test(lines[0])) {
    const end = lines.findIndex((l, n) => n > 0 && /^---\s*$/.test(l))
    if (end > 0) i = end + 1
  }
  const found: { text: string; line: number; level: number }[] = []
  let fence: string | null = null
  for (; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i])?.[1]
    if (f) {
      // Closed by the same mark, at least as long.
      if (!fence) fence = f
      else if (f[0] === fence[0] && f.length >= fence.length) fence = null
      continue
    }
    if (fence) continue
    const m = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(stripBlockId(lines[i]))
    const text = m?.[2]
      .replace(/!?\[\[([^\]\n]+?)\]\]/g, (_, inner: string) => linkLabel(inner))
      .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
      .replace(/\*\*|__|[*`~=]{1,2}/g, '')
      .trim()
    if (m && text) found.push({ text, line: i, level: m[1].length })
  }
  const top = Math.min(...found.map((h) => h.level))
  return found.map(({ text, line, level }) => ({ text, line, depth: level - top }))
}
