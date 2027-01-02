// A note's name written in another note without a link to it, as Obsidian's "Unlinked mentions".
import { escapeRe } from '#/lib/escape-re'
import { splitFrontmatter } from '#/lib/tags'

const MIN_LETTERS = 3

/** What to look for: its name and aliases, longest first. Not one of a letter or two, nor a date or a number, which are written for themselves. */
export const namesToFind = (title: string, aliases: readonly string[]) =>
  [...new Map([title, ...aliases].map((n) => n.trim()).filter((n) => (n.match(/\p{L}/gu) ?? []).length >= MIN_LETTERS && !/[[\]|\n]/.test(n)).map((n) => [n.toLowerCase(), n])).values()].sort((a, b) => b.length - a.length)

/** Any of the names, as whole words, whatever their case. */
export const namesPattern = (names: readonly string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_])`, 'giu')

// What isn't words, or has a meaning a link would break: code, links, addresses, #tags, ~channels and /folders, footnotes' names, block ids.
const NOT_WORDS =
  /```[\s\S]*?(?:```|(?![\s\S]))|~~~[\s\S]*?(?:~~~|(?![\s\S]))|`[^`\n]*`|!?\[\[[^\]\n]{0,1000}\]\]|!?\[[^\]\n]{0,1000}\]\([^)\n]{0,4000}\)|\[\^[^\]\s]{1,200}\]|<[^>\n]{1,1000}>|\b[a-z][a-z0-9+.-]{1,20}:\/\/\S+|\bwww\.\S+|[^\s@]{1,200}@[^\s@]{1,200}|(?<![^\s(])[#~/][^\s)]+|[ \t]\^[A-Za-z0-9-]+[ \t]*$/gim

export type Found = { line: number; raw: string; at: { from: number; to: number }[] }

/** The lines of a note that say one of the names in their words, counted from 0, and where in them. */
export function unlinkedIn(body: string, pattern: RegExp): Found[] {
  const { content } = splitFrontmatter(body)
  const first = body.slice(0, body.length - content.length).split('\n').length - 1
  const lines = content.split('\n')
  const words = content.replace(NOT_WORDS, (s) => s.replace(/[^\n]/g, '\0')).split('\n')
  return words.flatMap((w, i) => {
    const at = [...w.matchAll(pattern)].map((m) => ({ from: m.index, to: m.index + m[0].length }))
    return at.length ? [{ line: first + i, raw: lines[i], at }] : []
  })
}

/** The line with its names linked: `target` is what goes in the brackets. Null in a table when the link needs a |, which would split its cell. */
export function linkedLine({ raw, at }: Pick<Found, 'raw' | 'at'>, target: string): string | null {
  let out = raw
  for (const { from, to } of [...at].reverse()) {
    const said = raw.slice(from, to)
    if (said !== target && /^\s*\|/.test(raw)) return null
    out = `${out.slice(0, from)}[[${said === target ? target : `${target}|${said}`}]]${out.slice(to)}`
  }
  return out
}
