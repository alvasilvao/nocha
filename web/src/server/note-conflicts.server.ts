// logs/note-conflicts.jsonl: one JSON line each time an edit couldn't be merged with a change made
// elsewhere, so the both-versions box was shown (or would have been). To see whether conflicts still
// happen and why, instead of guessing. Stays in the data folder, like the other logs.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './paths.server'
import type { Clash } from '#/lib/merge3'

export const CONFLICT_LOG = path.join(ROOT, 'logs', 'note-conflicts.jsonl')
/** Past this the log moves to note-conflicts.1.jsonl (replacing the one there) and starts again. */
const MAX_BYTES = 2_000_000
const LINE_MAX = 300

export type ConflictEntry = {
  /** When (ms since 1970). */
  at: number
  note: string
  /** save: refused by Nocha; draft: text left unsaved on a device, found on opening the note; typing: a change made elsewhere arrived during a save. */
  where: 'save' | 'draft' | 'typing'
  /** Why it couldn't merge: the same lines changed (clash), the old text unknown (an older page or draft), or the note gone. */
  why: 'clash' | 'no-base' | 'gone'
  /** iphone, mac, … (lib/perf.ts device()), and the page's build. */
  dev?: string
  build?: string
  /** The lines both changed: as they were, and what each side made of them (cut short). */
  clash?: Clash
}

const cut = (ls: unknown) =>
  Array.isArray(ls) ? ls.slice(0, 20).map((l) => String(l).slice(0, LINE_MAX)) : []

/** A clash as sent by a page: only lists of short strings. */
export function checkClash(c: unknown): Clash | undefined {
  if (!c || typeof c !== 'object') return undefined
  const r = c as Record<string, unknown>
  return { base: cut(r.base), mine: cut(r.mine), theirs: cut(r.theirs) }
}

export function recordConflict(e: ConflictEntry, file = CONFLICT_LOG) {
  const entry = {
    ...e,
    ...(e.dev && /^[a-z]{1,12}$/.test(e.dev) ? { dev: e.dev } : { dev: undefined }),
    ...(e.build && /^[a-z0-9]{1,16}$/.test(e.build) ? { build: e.build } : { build: undefined }),
    ...(e.clash ? { clash: checkClash(e.clash) } : {}),
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, file.replace(/\.jsonl$/, '.1.jsonl'))
    } catch {
      // No log yet.
    }
    fs.appendFileSync(file, JSON.stringify(entry) + '\n')
  } catch (err) {
    console.warn('notes: could not log a conflict', err) // never in the way of the save itself
  }
}
