// A note's tables, callouts and cards (`![[…]]`: a quote, a picture), drawn, sent with its text: the editor shows them at
// once, not their markdown first.
import { lineEmbed } from '#/lib/blocks'
import { MAX_CARDS, cardMarkdown, drawnBlocks } from '#/lib/drawn-blocks'
import { renderMarkdown } from './markdown.server'

/** Longest a note's may take together. */
const DRAW_MS = 3000

/** By their markdown, a card by its target; undefined when there are none. Only the first MAX_CARDS cards: the editor fetches the rest. */
export function drawnOf(body: string): Record<string, string> | undefined {
  if (!/^ {0,3}>[^\S\n]*\[!|\||^[^\S\n]*!\[\[/m.test(body)) return undefined
  const lines = body.split('\n')
  const cards = [...new Set(lines.map(lineEmbed).filter((t) => t !== null))].slice(0, MAX_CARDS)
  const all = [...drawnBlocks(lines).map((b) => b.md), ...cards]
  if (!all.length) return undefined
  // Each can take long (markdown.server.ts): past this, the rest show their markdown until the editor has them.
  const until = Date.now() + DRAW_MS
  return Object.fromEntries(all.flatMap((key) => (Date.now() > until ? [] : [[key, renderMarkdown(cardMarkdown(key))]])))
}
