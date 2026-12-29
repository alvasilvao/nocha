// How many words a text has, for the Activity page (server/activity.server.ts): the words someone wrote, not what
// Markdown, dates or a link's page add. Runs in the page too (lib/pasted.ts).

import { splitFrontmatter } from '#/lib/tags'

// Chinese, Japanese and Thai don't put spaces between words: each character counts.
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’.\-_][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu
const NOT_WORDS = [
  /!\[\[[^\]\n]*\]\]/g, // a picture, a file or a quote shown
  /!?\[[^\]\n]*\]\((?:https?:|\/)[^)\s]*\)/g, // a link: its words are usually its page's title
  /https?:\/\/\S+/g,
  /<!--[\s\S]*?-->/g,
  /^\s*(?:[-*+]|\d+[.)])\s+(?:[[(][^\])\n]?[\])]\s+)?/gm, // a list's mark, a to-do's box
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}:\d{2}\b/g,
  /🔔\s*\d+m?/gu,
  /🔁[^📅🔔✅\n]*/gu, // how often a to-do repeats
  /\s\^[\w-]+$/gm, // a block id
]

export function countWords(text: string) {
  let t = text
  for (const r of NOT_WORDS) t = t.replace(r, ' ')
  return t.match(WORD)?.length ?? 0
}

/** The words in a message I sent: without the lines it quotes. */
export const messageWords = (body: string) => countWords(body.replace(/^\s*>.*$/gm, ''))

const withoutProperties = (body: string) => splitFrontmatter(body).content

/** The words an edit added (below 0: took away). A line moved, or a to-do ticked, is none. */
export function wordsAdded(before: string, after: string) {
  const a = withoutProperties(before).split('\n')
  const b = withoutProperties(after).split('\n')
  // Only between the first and the last line that differ: a save is a few lines of a long note.
  let from = 0
  while (from < a.length && from < b.length && a[from] === b[from]) from++
  let end = 0
  while (end < a.length - from && end < b.length - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const middle = (lines: string[]) => countWords(lines.slice(from, lines.length - end).join('\n'))
  return middle(b) - middle(a)
}
