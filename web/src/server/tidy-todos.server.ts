// To-dos at the bottom of daily notes (Settings → Notes, off unless chosen): once a daily note has been
// left alone for IDLE_MS, its open to-dos go under `## To do` and the ticked ones under `## Done`, at its
// end (lib/tidy-todos.ts). Only lines moving, no AI; the nightly review does the rest.
//
// Left alone: its file hasn't changed, and nobody typed, tapped or scrolled in it where it's open
// (touchNote, sent by the page: components/NoteSession.tsx). A note saved in between isn't written over.
// Looked at with the reminders' timer (reminders.server.ts). Server only.
import fs from 'node:fs'
import { asAuthor } from './note-changes.server'
import { Conflict, fileOf, hashOf, readNoteFile, refresh, saveNote } from './notes.server'
import { dailyId, parseDaily } from './periodic.server'
import { readSettings } from './settings.server'
import { tidyTodos } from '#/lib/tidy-todos'

export const IDLE_MS = 3 * 60_000
/** Another day's note only this long after it changed: turning it on never goes through every old one. */
const RECENT_MS = 60 * 60_000

const g = globalThis as { __notesTouched?: Map<string, number> }
const touched = () => (g.__notesTouched ??= new Map())

/** Somebody is reading or writing in this note now. */
export function touchNote(id: string, now = Date.now()) {
  if (parseDaily(id)) touched().set(id, now)
}

/** Tidies the daily notes left alone. Returns the ones it changed. Never throws. */
export function tidyIdle(now = Date.now()): string[] {
  const changed: string[] = []
  try {
    for (const [id, at] of touched()) if (now - at >= IDLE_MS) touched().delete(id)
    if (readSettings().tidyTodos !== 'on') return changed
    const today = dailyId(new Date(now))
    for (const e of refresh().values()) {
      if (!parseDaily(e.id) || (e.id !== today && now - e.mtime > RECENT_MS)) continue
      if (touched().has(e.id)) continue
      if (tidyNote(e.id, now)) changed.push(e.id)
    }
  } catch (e) {
    console.error('Tidying to-dos:', e)
  }
  return changed
}

function tidyNote(id: string, now: number) {
  try {
    // The file's own time, not the index's, which may be a moment behind.
    if (now - fs.statSync(fileOf(id)).mtimeMs < IDLE_MS) return false
    const body = readNoteFile(id)
    if (body === null) return false
    const next = tidyTodos(body)
    if (next === body) return false
    asAuthor('nocha', 'tidy', () => saveNote(id, next, hashOf(body)))
    return true
  } catch (e) {
    // Changed or gone meanwhile: next time.
    if (!(e instanceof Conflict) && (e as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Tidying ${id}:`, e)
    return false
  }
}
