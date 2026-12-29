// A note's tables, callouts and cards (`![[…]]`: a quote, a picture), drawn, sent with its text: the editor shows them at
// once, not their markdown first.
import { lineEmbed } from '#/lib/blocks'
import { cardMarkdown, drawnBlocks } from '#/lib/drawn-blocks'
import { renderMarkdown } from './markdown.server'

/** As many cards as the editor asks for at once (functions/notes.ts getEmbeds): it fetches the rest. */
const MAX_CARDS = 100

/** By their markdown, a card by its target; undefined when there are none. */
export function drawnOf(body: string): Record<string, string> | undefined {
  if (!/^ {0,3}>\s*\[!|\||^\s*!\[\[/m.test(body)) return undefined
  const lines = body.split('\n')
  const cards = [...new Set(lines.map(lineEmbed).filter((t) => t !== null))].slice(0, MAX_CARDS)
  const all = [...drawnBlocks(lines).map((b) => b.md), ...cards]
  return all.length ? Object.fromEntries(all.map((key) => [key, renderMarkdown(cardMarkdown(key))])) : undefined
}
