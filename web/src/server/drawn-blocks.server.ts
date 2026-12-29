// A note's tables and callouts, drawn, sent with its text: the editor shows them at once, not their markdown first.
import { drawnBlocks } from '#/lib/drawn-blocks'
import { renderMarkdown } from './markdown.server'

/** By their markdown; undefined when there are none. */
export function drawnOf(body: string): Record<string, string> | undefined {
  if (!/^ {0,3}>\s*\[!|\|/m.test(body)) return undefined
  const all = drawnBlocks(body.split('\n'))
  return all.length ? Object.fromEntries(all.map((b) => [b.md, renderMarkdown(b.md)])) : undefined
}
