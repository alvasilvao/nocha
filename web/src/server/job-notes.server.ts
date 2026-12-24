// A job's post, written to its note. One I edited keeps my version, folded at the end, with a line on
// top saying it happened (composeRewrite). Server only.
import { notify } from './bus.server'
import { checkNew, fileOf, hashOf, readNoteFile, refresh, writeAtomic } from './notes.server'
import { blockIdOf, stripBlockId } from '#/lib/blocks'

/** At most this many earlier versions are kept at the end of a note. */
const MAX_KEPT = 3

const NOTICE = /^> \[!info\] Rewritten by /
const KEPT = /^> \[!quote\]- Earlier version\b/

/**
 * A note in three parts: the rewrite notice on top (if any), the text, and the earlier versions
 * kept at the end (each a folded `> [!quote]- Earlier version …` callout).
 */
function splitNote(body: string) {
  const lines = body.split('\n')
  let start = 0
  if (NOTICE.test(lines[0] ?? '')) {
    start = 1
    while (start < lines.length && lines[start].startsWith('>')) start++
  }
  const keptAt = lines.findIndex((l, i) => i >= start && KEPT.test(l))
  const end = keptAt < 0 ? lines.length : keptAt
  const kept: string[] = []
  if (keptAt >= 0) {
    let cur: string[] = []
    for (const l of lines.slice(keptAt)) {
      if (KEPT.test(l) && cur.length) {
        kept.push(cur.join('\n').trimEnd())
        cur = []
      }
      if (l.startsWith('>') || KEPT.test(l)) cur.push(l)
      // A blank line between callouts separates them; anything else after them stays in the last one.
      else if (l.trim()) cur.push('> ' + l)
    }
    if (cur.length) kept.push(cur.join('\n').trimEnd())
  }
  return {
    notice: start ? lines.slice(0, start).join('\n') : null,
    text: lines.slice(start, end).join('\n').trim(),
    kept,
  }
}

const when = (t: number) =>
  new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '')

const quote = (text: string) =>
  text
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n')

const withoutBlockIds = (text: string) => text.split('\n').map((l) => (blockIdOf(l) ? stripBlockId(l) : l)).join('\n')

/** The new text with the block ids of the old one's lines that are in it unchanged (each id once). */
export function keepBlockIds(old: string, next: string) {
  const ids = new Map<string, string>()
  for (const l of old.split('\n')) {
    const id = blockIdOf(l)
    if (id && !ids.has(stripBlockId(l))) ids.set(stripBlockId(l), id)
  }
  if (!ids.size) return next
  return next
    .split('\n')
    .map((l) => {
      const id = l.trim() && !blockIdOf(l) ? ids.get(l.trimEnd()) : undefined
      if (!id) return l
      ids.delete(l.trimEnd())
      return `${l.trimEnd()} ^${id}`
    })
    .join('\n')
}

/**
 * What a job writes to a note that may already be there. `lastJobText` is the text the job
 * wrote last time (its hash); if the note's text is still that, or the note is new, the job's
 * new text simply replaces it. If I edited it (or the note was mine), my text is kept, folded,
 * at the end, newest first (at most MAX_KEPT), under a notice saying who rewrote it and when.
 * Versions kept before stay through later rewrites.
 */
function composeRewrite(current: string | null, next: string, lastJobHash: string | null, by: string, now = Date.now()) {
  let body = next.trim()
  if (current === null) return body + '\n'
  const { notice, text, kept } = splitNote(current)
  // Block ids written in by quoting a line (lib/blocks.ts) aren't edits; they stay on the lines the
  // job writes again unchanged, so the quotes' links still find them.
  const own = withoutBlockIds(text)
  const edited = !!own && own !== body && hashOf(own) !== lastJobHash
  body = keepBlockIds(text, body)
  let keep = kept
  let top = notice
  if (edited) {
    keep = [`> [!quote]- Earlier version (before ${when(now)})\n${quote(text)}`, ...kept]
    top = `> [!info] Rewritten by ${by} on ${when(now)} · your earlier version is at the end`
  }
  keep = keep.slice(0, MAX_KEPT)
  return [top, body, ...keep].filter(Boolean).join('\n\n') + '\n'
}

/**
 * Writes a job's post to its note (<channel folder>/<name>, e.g. Jobs/Football/2026-12-14) and returns what's in the note now and
 * the hash to keep as job_hash (of the job's own text, not of what was kept around it).
 */
export function writeJobNote(noteId: string, next: string, lastJobHash: string | null, by: string) {
  checkNew(noteId)
  const current = readNoteFile(noteId)
  const content = composeRewrite(current, next, lastJobHash, by)
  if (content !== current) writeAtomic(fileOf(noteId), content)
  refresh()
  // Pages are told only when the note changed (a job reposting the same text isn't news).
  if (content !== current) notify('notes')
  return { content, jobHash: hashOf(next.trim()) }
}
