// A note's text as a post shows it, sent with it: what's on the screen until its editor is (components/NoteText.tsx).
import { splitFrontmatter } from '#/lib/tags'
import { renderMarkdown } from './markdown.server'

/** Drawing takes longer the longer it is, and it's drawn again at each save: a longer note shows its markdown meanwhile. */
const MAX_CHARS = 200_000

/** Without its frontmatter (components/Properties.tsx shows it), nor a first `# Title` that only says `title` again: the editor hides that too (live-preview.ts titleLines). */
export function noteHtml(body: string, title: string) {
  if (body.length > MAX_CHARS) return undefined
  let md = splitFrontmatter(body).content
  const first = /^\s*#[ \t]+(.*?)[ \t]*(?:\n|$)/.exec(md)
  if (first?.[1].toLowerCase() === title.trim().toLowerCase() && md.slice(first[0].length).trim()) md = md.slice(first[0].length)
  return renderMarkdown(md)
}
