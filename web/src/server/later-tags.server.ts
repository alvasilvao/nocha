// #later: a link on a line of the Journal with that tag is on Read later, as a `- [ ]` line is on To-do. Taking the
// tag (or the line) out takes the link off, if the tag put it there and it's still to read. What's done on Read
// later itself (read, archived) changes nothing in the note, and the tag doesn't bring it back.
//
// It follows the record of who changed each note (note-changes.server.ts), once the note has been left alone for a
// moment. Only my changes count, here or in another app: Nocha fetches a saved link's page, so a run that can't
// reach the web mustn't get an address fetched by writing it in a note. Each link is put down to the change that
// tagged it, so mine counts also when a job changed the note right after. Server only.
import fs from 'node:fs'
import { notify } from './bus.server'
import { db, stmt } from './db.server'
import { isToRead, saveLink } from './later.server'
import { links } from './markdown.server'
import { fileOf, readNoteFile, refresh } from './notes.server'
import { parseDaily } from './periodic.server'
import { store, stored } from './settings.server'
import { LATER, laterLines } from './later-lines.server'
import { tagKey } from '#/lib/tags'

/** Left alone this long: an address half typed isn't fetched. */
export const QUIET_MS = 10_000
/** A note new to Nocha for a day longer ago than this came with a folder of notes: its links aren't news. */
const OLD_MS = 14 * 86_400_000
/** The last change looked at (note_changes.id). */
const AT = 'later_tags_at'
const MINE = new Set(['me', 'nocha', 'outside'])

/** The links on lines tagged #later, with their words. */
export const taggedLinks = (body: string) => linksOn(laterLines(body))

function linksOn(lines: string[]): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of lines) for (const l of links(line)) if (/^https?:\/\//.test(l.url) && !found.has(l.url)) found.set(l.url, l.title)
  return found
}

type Change = { id: string; author: string; summary: string; later: string | null }

/** Whether it was me who last tagged a link, or took its tag out: `known` are those tagged before these changes. */
function whoseTags(made: Change[], known: string[]) {
  // One not seen coming or going (a change from before they kept their lines): mine if they all were.
  const all = made.every((c) => MINE.has(c.author))
  const mine = new Map<string, boolean>()
  let was = new Set(known)
  for (const c of made) {
    if (c.later === null) continue
    const now = new Set(linksOn(JSON.parse(c.later) as string[]).keys())
    for (const url of [...now, ...was]) if (now.has(url) !== was.has(url)) mine.set(url, MINE.has(c.author))
    was = now
  }
  return (url: string) => mine.get(url) ?? all
}

type Save = (url: string, title: string) => void
const save: Save = (url, title) => void saveLink(url, title, undefined, undefined, { inNote: true })

/** Brings Read later up to date with the Journal's tags. Never throws. */
export function syncLaterTags(now = Date.now(), quiet = QUIET_MS, add: Save = save) {
  try {
    sync(now, quiet, add)
  } catch (e) {
    console.error('read later tags:', e)
  }
}

function sync(now: number, quiet: number, add: Save) {
  const notes = refresh()
  const last = stored(AT)
  const top = (stmt('SELECT COALESCE(MAX(id), 0) FROM note_changes', true).get() as number) || 0
  const track = stmt('INSERT INTO later_tags (note_id, url, added) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
  if (last === undefined) {
    // The first time: what's tagged already is known, not saved.
    db.transaction(() => {
      for (const n of notes.values())
        if (parseDaily(n.id) && n.tags.some((t) => tagKey(t) === LATER)) for (const url of taggedLinks(readNoteFile(n.id) ?? '').keys()) track.run(n.id, url, 0)
      store(AT, String(top))
    })()
    return
  }
  if (top <= Number(last)) return
  const changes = stmt('SELECT note_id AS id, author, summary, later FROM note_changes WHERE id > ? AND id <= ? ORDER BY id').all(Number(last), top) as Change[]
  const byNote = new Map<string, Change[]>()
  for (const c of changes) if (parseDaily(c.id)) byNote.set(c.id, [...(byNote.get(c.id) ?? []), c])

  const gone: { id: string; url: string; added: number; mine: boolean }[] = []
  const fresh: { id: string; url: string; title: string; mine: boolean }[] = []
  for (const [id, made] of byNote) {
    const body = readNoteFile(id)
    if (body === null) continue // deleted, or its folder is away: nothing is taken off for that
    // In whole milliseconds, as now is: one written in this same one is not from later.
    if (now - Math.floor(fs.statSync(fileOf(id)).mtimeMs) < quiet) return // all of it, next time
    const came = made.some((c) => c.summary === 'new note') && now - parseDaily(id)!.getTime() > OLD_MS
    const tagged = taggedLinks(body)
    const known = stmt('SELECT url, added FROM later_tags WHERE note_id = ?').all(id) as { url: string; added: number }[]
    const mine = whoseTags(made, known.map((k) => k.url))
    for (const [url, title] of tagged) if (!known.some((k) => k.url === url)) fresh.push({ id, url, title, mine: mine(url) && !came })
    for (const k of known) if (!tagged.has(k.url)) gone.push({ id, ...k, mine: mine(k.url) })
  }
  // New ones first: a line moved to another day is still tagged there. Moved, it isn't tagged anew: one read stays read.
  const moved = new Set(gone.map((g) => g.url))
  for (const { id, url, title, mine } of fresh) {
    let added = 0
    if (mine && !moved.has(url) && !isToRead(url))
      try {
        add(url, title)
        added = 1
      } catch (e) {
        console.error('read later tags:', e)
      }
    track.run(id, url, added)
  }
  for (const { id, url, added, mine } of gone) {
    stmt('DELETE FROM later_tags WHERE note_id = ? AND url = ?').run(id, url)
    if (!added || !mine) continue
    // Tagged in another note as well: that one keeps it.
    if (stmt('UPDATE later_tags SET added = 1 WHERE url = ?').run(url).changes) continue
    if (stmt("DELETE FROM saved WHERE kind = 'read' AND url = ? AND done_at IS NULL AND archived_at IS NULL").run(url).changes) notify('sidebar')
  }
  store(AT, String(top))
}
