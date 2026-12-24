// Marked asks each extension, at every step through a text, where its next match starts. Searching what's left of
// the text each time takes minutes on a long one, and stops the whole server: here each search is remembered
// until the text has passed it. Server only.
import { Lexer } from 'marked'

/** For each text being read, innermost last: by extension, its next match counted from the text's end (-1: none left). */
const texts: Map<string, number>[] = []

const done = Symbol.for('nocha.marked-starts')
const proto = Lexer.prototype as unknown as Record<PropertyKey, unknown>
if (!proto[done]) {
  proto[done] = texts
  for (const name of ['blockTokens', 'inlineTokens']) {
    const read = proto[name] as (...a: unknown[]) => unknown
    proto[name] = function (this: unknown, ...args: unknown[]) {
      const all = proto[done] as typeof texts
      all.push(new Map())
      try {
        return read.apply(this, args)
      } finally {
        all.pop()
      }
    }
  }
}

/** An extension's `start`: what's left is always the end of the same text, so a match keeps its place from there. */
export function startOf(name: string, find: (src: string) => number | undefined) {
  return (src: string): number | undefined => {
    const known = (proto[done] as typeof texts).at(-1)
    const next = known?.get(name)
    if (next === -1) return undefined
    if (next !== undefined && src.length >= next) return src.length - next
    const at = find(src)
    known?.set(name, at === undefined ? -1 : src.length - at)
    return at
  }
}
