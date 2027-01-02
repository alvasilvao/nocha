// What I do to notes from their pages: make, save, move, quote, see them (functions/notes.ts). The files
// themselves: notes.server.ts. Server only.
import { moveProjectFolders } from './projects.server'
import { syncFeeds } from './feeds.server'
import { didLook } from './look-around.server'
import { readStamp } from './hash.server'
import { recordConflict } from './note-conflicts.server'
import { nameNow } from './note-moves.server'
import { moveThreadNote } from './thread-notes.server'
import {
  Conflict,
  appendNote,
  channelAround,
  channelMarks,
  checkFolder,
  checkTitle,
  createNote,
  hashOf,
  readNoteFile,
  refresh,
  renameFolder,
  renameNote,
  saveNote,
} from './notes.server'
import { markSeen } from './notes-new.server'
import { noteOpened } from './recent-notes.server'
import { wroteIn } from './written.server'
import type { SeenNote } from './notes-new.server'
import { noteTarget, readNotificationsAbout } from './notifications.server'
import { markSent, wasSent } from './once.server'
import { keepOldNameAsAlias } from './page-aliases.server'
import { ensureDaily, fillTemplate, parseDaily, readTemplate } from './periodic.server'
import { clearDueNoteReminder } from './reminders.server'
import { anchorQuote } from '#/lib/blocks'

const joinId = (folder: string, title: string) => (folder ? `${folder}/${title}` : title)

/** A new note by name; a periodic one from its template. Its id. */
export function makeNote(folder: string, name: string, template?: string) {
  const title = checkTitle(name)
  const id = joinId(checkFolder(folder), title)
  const day = parseDaily(id)
  if (day && !template) return ensureDaily(day)
  let body = ''
  if (template) {
    const tpl = readTemplate(template)
    if (tpl === null) throw new Error(`No template called “${template}”`)
    body = fillTemplate(tpl, title)
  }
  return createNote(id, body)
}

/** A quote at the end of a note, after a blank line: today's note if none is given. The note's id. */
export function addQuote(text: string, note?: string) {
  if (!text.trim()) throw new Error('Nothing to quote')
  const id = note ?? ensureDaily()
  if (readNoteFile(id) === null) throw new Error('That note is gone')
  appendNote(id, '\n' + text)
  return id
}

/**
 * The line in a note a quote starts on, marked so a link can point at it (lib/blocks.ts anchorQuote):
 * what goes after `#`, or null if it can't be found. `line`: where it's thought to be (a note editor's).
 */
export function markQuote(id: string, text: string, line?: number): { ref: string | null } {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = readNoteFile(id)
    if (current === null) return { ref: null }
    const a = anchorQuote(current, text, line)
    if (!a) return { ref: null }
    if (a.body === current) return { ref: a.ref }
    try {
      saveNote(id, a.body, hashOf(current))
      return { ref: a.ref }
    } catch (e) {
      // Changed between the read and the write (an autosave): read again.
      if (!(e instanceof Conflict)) throw e
    }
  }
  return { ref: null }
}

type Version = { body: string; hash: string; at: number }

/**
 * Saves a note's text over the version it was edited from. ok, `body`: what the file holds now; not the
 * text sent when it was merged with a change made elsewhere.
 */
export function saveBody(data: { id: string; body: string; baseHash: string; baseBody?: string; pasted?: number; key: string | undefined; dev?: string; build?: string }):
  | ({ ok: true; id: string } & Version)
  | { ok: false; id: string; error: string; current: Version | null; gone?: boolean } {
  // Renamed since, on another device: into the note by its new name (`id`).
  let id = nameNow(data.id)
  if (readNoteFile(id) === null) {
    // Renamed outside Nocha a moment ago, maybe, and not seen yet. Its post goes with it by its text, so before that changes.
    refresh({ force: true })
    syncFeeds()
    id = nameNow(data.id)
  }
  // Sent again because its answer never came: it's in the file, with whatever changed since.
  const there = wasSent(data.key) ? readNoteFile(id) : null
  if (there !== null) return { ok: true, id, hash: hashOf(there), body: there, at: readStamp() }
  try {
    const before = readNoteFile(id)
    const saved = saveNote(id, data.body, data.baseHash, data.baseBody, true)
    markSent(data.key)
    // My change alone, not what it was merged with. Already in the file (sent by another tab): counted then.
    if (before !== data.body) wroteIn(id, data.baseBody ?? before ?? '', data.body, data.pasted)
    noteOpened(id)
    if (parseDaily(id) && data.body.trim()) didLook('write')
    return { ok: true, id, ...saved, at: readStamp() }
  } catch (e) {
    if (!(e instanceof Error)) throw e
    // On a conflict, send what's in the file now, so both versions can be shown.
    let current: Version | null = null
    if (e instanceof Conflict) {
      recordConflict({ at: Date.now(), note: id, where: 'save', why: e.why ?? 'clash', dev: data.dev, build: data.build, clash: e.clash })
      const body = readNoteFile(id)
      if (body !== null) current = { body, hash: hashOf(body), at: readStamp() }
    }
    return { ok: false, id, error: e.message, current, gone: e instanceof Conflict && e.why === 'gone' }
  }
}

/** Moves or renames a note. */
export function moveNoteTo(id: string, folder: string, title: string) {
  const newId = joinId(checkFolder(folder), title === id.slice(id.lastIndexOf('/') + 1) ? title : checkTitle(title))
  const linksUpdated = renameNote(id, newId)
  moveThreadNote(id, newId)
  keepOldNameAsAlias(id, newId)
  return { id: newId, linksUpdated }
}

/** Renames or moves a folder (and everything in it). */
export async function moveFolderTo(oldFolder: string, newFolder: string) {
  const to = checkFolder(newFolder)
  // A channel can't go inside another (its tag would stop counting, and its posts leave it).
  const from = checkFolder(oldFolder)
  const holdsChannel = [...channelMarks().keys()].some((f) => f === from || f.startsWith(from + '/'))
  const around = channelAround(to.includes('/') ? to.slice(0, to.lastIndexOf('/')) : '')
  if (holdsChannel && around) throw new Error(`${around} is a channel: a channel can’t go inside another`)
  const linksUpdated = await moveProjectFolders(from, to, (prepared) => renameFolder(from, to, prepared))
  syncFeeds()
  return { folder: to, linksUpdated }
}

/** A note that's gone, made again with what was typed in it (the Drafts page). */
export const remakeNote = (id: string, body: string) => {
  const made = createNote(joinId(checkFolder(id.slice(0, Math.max(0, id.lastIndexOf('/')))), checkTitle(id.slice(id.lastIndexOf('/') + 1))), body)
  syncFeeds()
  return made
}

/** I've seen these notes; `opened`: on their page, which reads their to-do alerts and due reminders too. */
export function sawNotes(notes: SeenNote[], opened: boolean) {
  markSeen(notes)
  // A to-do alert's note opened: the alert is read too.
  if (opened) {
    const ids = notes.map((n) => (typeof n === 'string' ? n : n.id))
    readNotificationsAbout(ids.map(noteTarget))
    ids.forEach(clearDueNoteReminder)
  }
}
