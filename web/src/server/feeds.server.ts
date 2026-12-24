// Channels as folders of notes. Server only.
//
// A folder of the notes vault tagged as a channel (a `.channel` file in it, notes.server.ts) is a
// channel; every note directly in it is a post there. Jobs' channels are in Jobs/ (Jobs/Football →
// #football), the Journal is Daily/, and any other folder can be tagged too (setChannel). The files are
// the truth: the message rows of those posts are their index (note_id), so unread state, threads,
// Catch up and search work as for any message. The tag names its channel, so a tagged folder moved
// or renamed keeps its channel, posts and read state.
//
// - A job's post that names a `note` is written to its channel's folder (writeJobNote).
// - My edits to those notes, in Nocha or elsewhere, update the message in place and never make
//   it unread. A note I add to the folder becomes a post from me; a note I delete or move away
//   takes its post out of the channel; a note moved between folders moves channels (syncFeeds).
// - A job rewriting a note I edited keeps my version, folded at the end, with a line on top
//   saying it happened (composeRewrite).
import { blockIdOf, stripBlockId } from '#/lib/blocks'
import fs from 'node:fs'
import path from 'node:path'
import { bus, notify } from './bus.server'
import { db, stmt } from './db.server'
import { myIdentity } from './settings.server'
import {
  NOTES_DIR,
  channelAround,
  channelMarks,
  checkNew,
  fileOf,
  hashOf,
  isChannelFolder,
  isUnread,
  markChanged,
  notesVersion,
  readNoteFile,
  refresh,
  removeChannelMark,
  renameFolder,
  renameNote,
  writeAtomic,
  writeChannelMark,
} from './notes.server'
import { parseDaily } from './periodic.server'
import { folders } from './paths.server'

export { isChannelFolder }

/** Where a job's channel gets its folder: Jobs/<its label> (nocha.toml's [folders]). */
const JOBS = folders().jobs

/** At most this many earlier versions are kept at the end of a note. */
const MAX_KEPT = 3

/** A name as a channel's: lower case, dashes. */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** A name a folder or note can have: without the characters links can't hold, nor a dot in front. */
export const safeName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')

/** The channel folder a note is a post in ('Jobs/Football' for 'Jobs/Football/2026-12-14'), or null. */
function feedFolderOf(noteId: string) {
  const slash = noteId.lastIndexOf('/')
  const folder = slash < 0 ? '' : noteId.slice(0, slash)
  return isChannelFolder(folder) ? folder : null
}

// ── Folders ↔ channels ───────────────────────────────────────────────────────────────────

/** The channel a folder's tag names, or ''. */
function markOf(folder: string) {
  try {
    return /^\s*channel\s*:\s*(\S+)\s*$/m.exec(fs.readFileSync(path.join(NOTES_DIR, ...folder.split('/'), '.channel'), 'utf8'))?.[1] ?? ''
  } catch {
    return ''
  }
}

/**
 * The channel's folder, given to it on its first note: Jobs/ and its label ('Jobs/Football'), or
 * the label with a number if another channel has that folder. The folder is tagged with the channel.
 */
export function channelFolder(channelId: string) {
  const ch = stmt('SELECT folder, label FROM channels WHERE id = ?').get(channelId) as
    | { folder: string | null; label: string }
    | undefined
  if (!ch) throw new Error(`No channel ${channelId}`)
  if (ch.folder) return ch.folder
  const base = `${JOBS}/${safeName(ch.label) || safeName(channelId) || 'Channel'}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE')
  let folder = base
  // A folder a run already tagged as this channel, for its notes (lib/jobs.py), is this channel's.
  const others = (f: string) => fs.existsSync(path.join(NOTES_DIR, ...f.split('/'))) && markOf(f) !== channelId
  for (let n = 2; taken.get(folder) || others(folder); n++) folder = `${base} ${n}`
  stmt('UPDATE channels SET folder = ? WHERE id = ?').run(folder, channelId)
  fs.mkdirSync(path.join(NOTES_DIR, ...folder.split('/')), { recursive: true })
  writeChannelMark(folder, channelId)
  return folder
}

/**
 * A renamed job's folder follows its name (Jobs/Berlin → Jobs/Munich), with links written with its path. Only
 * while it has the name Nocha gave it: one I renamed or moved stays. Call before the channel shows the new label.
 * `root`: the folder it was given its own in (a study topic's is Study/).
 */
export function renameJobFolder(channelId: string, label: string, root = JOBS) {
  // A folder a run has just tagged may not have its channel yet.
  syncFeeds()
  const ch = stmt('SELECT folder, label FROM channels WHERE id = ?').get(channelId) as
    | { folder: string | null; label: string }
    | undefined
  if (!ch?.folder) return
  const given = `${root}/${safeName(ch.label)}`
  if (ch.folder !== given && !(ch.folder.startsWith(given + ' ') && /^\d+$/.test(ch.folder.slice(given.length + 1)))) return
  const name = safeName(label)
  if (!name || name === safeName(ch.label)) return
  const base = `${root}/${name}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE AND id != ?')
  // Whatever the case: `lower` and `Lower` are one folder on a Mac, where these notes may be synced.
  const beside = path.join(NOTES_DIR, ...root.split('/'))
  const names = new Set(
    (fs.existsSync(beside) ? fs.readdirSync(beside) : []).filter((n) => `${root}/${n}` !== ch.folder).map((n) => n.toLowerCase()),
  )
  const others = (f: string) => names.has(f.slice(root.length + 1).toLowerCase())
  let folder = base
  for (let n = 2; taken.get(folder, channelId) || others(folder); n++) folder = `${base} ${n}`
  let from = ch.folder
  // Only the case changes: syncFeeds takes the two for one folder, so it goes by way of another name.
  if (from.toLowerCase() === folder.toLowerCase()) {
    from = `${folder} (renaming)`
    renameFolder(ch.folder, from)
    syncFeeds()
  }
  renameFolder(from, folder)
  syncFeeds()
}

/**
 * A renamed study topic's notes follow its name: the topic note (Study/Rust.md) and the lessons folder
 * (Study/Rust/), with links to them. A lessons folder I renamed or moved stays. All or nothing.
 */
export function renameTopicNotes(channelId: string, from: string, to: string) {
  const note = (name: string) => `Study/${name}`
  const hasNote = fs.existsSync(path.join(NOTES_DIR, 'Study', `${from}.md`))
  if (hasNote) renameNote(note(from), note(to))
  try {
    renameJobFolder(channelId, to, 'Study')
  } catch (e) {
    if (hasNote) renameNote(note(to), note(from))
    throw e
  }
}

/** A channel id no channel has yet: folder:<name>, with a number if needed. */
function freeChannelId(folder: string) {
  const base = `folder:${folder.slice(folder.lastIndexOf('/') + 1)}`
  const taken = stmt('SELECT 1 FROM channels WHERE id = ?')
  let id = base
  for (let n = 2; taken.get(id); n++) id = `${base} ${n}`
  return id
}

/** A channel for a folder I tagged (named after the folder, shown with a folder icon). */
function channelForNewFolder(folder: string, id = freeChannelId(folder)) {
  const name0 = folder.slice(folder.lastIndexOf('/') + 1)
  const base = slug(name0) || 'folder'
  const taken = stmt('SELECT 1 FROM channels WHERE name = ?')
  let name = base
  for (let n = 2; taken.get(name); n++) name = `${base}-${n}`
  stmt(
    `INSERT INTO channels (id, name, icon, label, folder, created_at) VALUES (?, ?, '📁', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET folder = excluded.folder`,
  ).run(id, name, name0, folder, Date.now())
  return id
}

/** Whether a channel's folder can stop being one: not a job's (it writes there) nor the Journal. */
export const canUntag = (channelId: string) => channelId.startsWith('folder:')

/**
 * Tags a folder as a channel (on) or takes the tag away (off), and brings the channels in line.
 * Returns the channel's name (on). Off, the folder's notes stay; its channel goes.
 */
export function setChannel(folder: string, on: boolean) {
  refresh({ force: true })
  if (on) {
    if (!fs.existsSync(path.join(NOTES_DIR, ...folder.split('/')))) throw new Error('This folder was moved or deleted elsewhere')
    const around = channelAround(folder)
    if (around === folder) return channelNameOf(folder)
    if (around) throw new Error(`It’s inside ${around}, which is a channel already`)
    const inside = [...channelMarks().keys()].find((f) => f.startsWith(folder + '/'))
    if (inside) throw new Error(`${inside}, inside it, is a channel: a channel can’t hold another`)
    writeChannelMark(folder, freeChannelId(folder))
  } else {
    if (!isChannelFolder(folder)) return null
    const id = channelMarks().get(folder) || (stmt('SELECT id FROM channels WHERE folder = ?', true).get(folder) as string | undefined)
    if (id && !canUntag(id)) throw new Error('This is a job’s channel (or the Journal): it stays one')
    removeChannelMark(folder)
    syncFeeds({ force: true, untagged: id })
    return null
  }
  syncFeeds()
  return on ? channelNameOf(folder) : null
}

const channelNameOf = (folder: string) =>
  (stmt('SELECT name FROM channels WHERE folder = ? COLLATE NOCASE', true).get(folder) as string | undefined) ?? null

// ── A job's rewrite of a note I edited ───────────────────────────────────────────────────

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

// ── Keeping the messages in step with the files ──────────────────────────────────────────

/**
 * When a post was written: the file's time, but for a daily note within its day (a note for a
 * past day edited later still sits on its day).
 */
function postTime(e: { id: string; mtime: number }) {
  const t = Math.round(e.mtime)
  const day = parseDaily(e.id)
  if (!day) return t
  const start = day.getTime()
  const end = new Date(day).setHours(23, 59, 0, 0)
  return t < start ? start : t > end ? end : t
}

/** How long a channel whose folder went missing waits for it. */
const GONE_DAYS = 30

type Row = { id: number; channel_id: string; note_id: string; hidden_at: number | null }

// __postHash: each post's note's hash when its text was last compared with the post (by message id).
const synced = globalThis as unknown as { __feedsSyncedAt?: number; __postHash?: Map<number, string> }

/**
 * Brings the posts of every channel folder in line with the notes on disk. Called before pages
 * read messages: when the notes haven't changed since the last sync (notesVersion), it does nothing
 * more than refresh() (`force`: sync anyway; `untagged`: a channel just turned off in Nocha, deleted now). Nocha's own changes to posts that are notes go
 * through their files, so they move the version too.
 */
export function syncFeeds({ force = false, untagged }: { force?: boolean; untagged?: string } = {}) {
  if (!fs.existsSync(NOTES_DIR)) return
  const notes = refresh()
  const version = notesVersion()
  if (!force && synced.__feedsSyncedAt === version) return
  const marks = channelMarks()
  const feedFolders = [...marks.keys()]
  const rows = stmt('SELECT id, channel_id, note_id, hidden_at FROM messages WHERE note_id IS NOT NULL').all() as Row[]
  // Read only for the few posts that need comparing: this runs after every save.
  const postBody = (r: Row) => stmt('SELECT body FROM messages WHERE id = ?', true).get(r.id) as string
  const byNote = new Map(rows.map((r) => [r.note_id, r]))
  // Oldest first, so posts found together get ids in the order they were written (a channel is
  // in id order); a daily note counts from its day.
  const files = [...notes.values()]
    .filter((e) => feedFolderOf(e.id) !== null && !isUnread(e.id))
    .sort((a, b) => postTime(a) - postTime(b))
  const present = new Set(files.map((e) => e.id))
  const changed = new Set<string>()
  // A note's text, read from its file when needed, once per sync (the index keeps none).
  // Null: it can't be read now (it went just after the walk, say), so nothing is done with it.
  const texts = new Map<string, string | null>()
  const text = (e: { id: string }) => {
    let t = texts.get(e.id)
    if (t === undefined) {
      try {
        t = fs.readFileSync(path.join(NOTES_DIR, ...e.id.split('/')) + '.md', 'utf8')
      } catch {
        t = null
        markChanged()
      }
      texts.set(e.id, t)
    }
    return t
  }
  const postHash = (synced.__postHash ??= new Map())

  db.transaction(() => {
    const channelOf = new Map(
      (stmt('SELECT id, folder FROM channels WHERE folder IS NOT NULL').all() as { id: string; folder: string }[]).map((c) => [
        c.folder.toLowerCase(),
        c.id,
      ]),
    )
    const setFolder = stmt('UPDATE channels SET folder = ? WHERE id = ?')
    const setNote = stmt('UPDATE messages SET note_id = ? WHERE id = ?')

    // A tagged folder whose tag names a channel that has another folder, now gone: the folder was
    // moved or renamed, and its channel and posts go with it.
    for (const folder of feedFolders) {
      const id = marks.get(folder)
      if (!id || channelOf.get(folder.toLowerCase()) === id) continue
      const known = stmt('SELECT folder FROM channels WHERE id = ?').get(id) as { folder: string | null } | undefined
      if (!known) continue
      const old = known.folder
      // Copied rather than moved (the old folder still carries the tag): the copy gets a channel of its own, below.
      if (old && marks.get(feedFolders.find((f) => f.toLowerCase() === old.toLowerCase()) ?? '') === id) continue
      if (channelOf.get(folder.toLowerCase())) continue // another channel holds this folder
      if (old) channelOf.delete(old.toLowerCase())
      // Free the old folder's name first (folder is unique).
      setFolder.run(null, id)
      setFolder.run(folder, id)
      if (id.startsWith('folder:')) stmt('UPDATE channels SET label = ? WHERE id = ?').run(folder.slice(folder.lastIndexOf('/') + 1), id)
      channelOf.set(folder.toLowerCase(), id)
      if (old) {
        const prefix = old.toLowerCase() + '/'
        for (const r of rows)
          if (r.note_id.toLowerCase().startsWith(prefix)) {
            const next = folder + r.note_id.slice(old.length)
            byNote.delete(r.note_id)
            r.note_id = next
            byNote.set(next, r)
            setNote.run(next, r.id)
          }
      }
      changed.add(id)
    }

    // Files gone from where their row says they are: moved (the same text turns up elsewhere) or deleted.
    // Not one that's there but couldn't be read.
    const orphans = rows.filter((r) => !present.has(r.note_id) && !isUnread(r.note_id))
    const orphanByBody = new Map<string | null, Row>()
    for (const r of orphans) {
      const body = postBody(r)
      if (!orphanByBody.has(body)) orphanByBody.set(body, r)
    }

    // Other tagged folders without a channel: a new tag (its channel, the one it names if that's new),
    // or a folder renamed outside Nocha whose tag names no channel (its notes came from one).
    for (const folder of feedFolders) {
      if (channelOf.has(folder.toLowerCase())) continue
      const tagged = marks.get(folder)
      if (tagged && !stmt('SELECT 1 FROM channels WHERE id = ?').get(tagged)) {
        channelOf.set(folder.toLowerCase(), channelForNewFolder(folder, tagged))
        changed.add(tagged)
        continue
      }
      const movedIn = orphanByBody.size ? files.filter((e) => feedFolderOf(e.id) === folder && orphanByBody.has(text(e))) : []
      const from = movedIn.map((e) => orphanByBody.get(text(e))!.channel_id)[0]
      const fromFolder = from && (stmt('SELECT folder FROM channels WHERE id = ?', true).get(from) as string | null)
      if (!tagged && from && fromFolder && !feedFolders.some((f) => f.toLowerCase() === fromFolder.toLowerCase())) {
        setFolder.run(folder, from)
        // A hand-made channel is named after its folder; a job's keeps its label.
        if (from.startsWith('folder:'))
          stmt('UPDATE channels SET label = ? WHERE id = ?').run(folder.slice(folder.lastIndexOf('/') + 1), from)
        channelOf.delete(fromFolder.toLowerCase())
        channelOf.set(folder.toLowerCase(), from)
      } else {
        channelOf.set(folder.toLowerCase(), channelForNewFolder(folder))
      }
      changed.add(channelOf.get(folder.toLowerCase())!)
    }

    const update = stmt('UPDATE messages SET body = ? WHERE id = ?')
    for (const e of files) {
      const channel = channelOf.get(feedFolderOf(e.id)!.toLowerCase())!
      const row = byNote.get(e.id)
      if (row) {
        // Moved in Nocha to another channel's folder: the post and its thread go there.
        if (row.channel_id !== channel) {
          stmt('UPDATE messages SET channel_id = ? WHERE id = ? OR thread_id = ?').run(channel, row.id, row.id)
          changed.add(row.channel_id).add(channel)
          row.channel_id = channel
        }
        // Edited (by me, Obsidian, sync): the post changes in place and stays read.
        // Only a note whose hash moved since the last sync is read and compared.
        if (postHash.get(row.id) !== e.hash) {
          const body = text(e)
          if (body === null) continue
          if (postBody(row) !== body) {
            update.run(body, row.id)
            changed.add(row.channel_id)
          }
          postHash.set(row.id, e.hash)
        }
        continue
      }
      const body = text(e)
      if (body === null) continue
      const moved = orphanByBody.size ? orphanByBody.get(body) : undefined
      if (moved) {
        orphanByBody.delete(body)
        stmt('UPDATE messages SET note_id = ?, channel_id = ?, hidden_at = NULL WHERE id = ?').run(e.id, channel, moved.id)
        stmt('UPDATE messages SET channel_id = ? WHERE thread_id = ?').run(channel, moved.id)
        moved.note_id = e.id
        changed.add(moved.channel_id).add(channel)
        continue
      }
      // One that went missing and is back: its post too, with its thread.
      const back = stmt('SELECT g.message_id AS id, g.hidden_at, m.channel_id FROM gone_posts g JOIN messages m ON m.id = g.message_id WHERE g.note_id = ? AND m.note_id IS NULL').get(e.id) as
        | { id: number; hidden_at: number | null; channel_id: string }
        | undefined
      if (back) {
        stmt('UPDATE messages SET note_id = ?, channel_id = ?, hidden_at = ?, body = ? WHERE id = ?').run(e.id, channel, back.hidden_at, body, back.id)
        stmt('UPDATE messages SET channel_id = ? WHERE thread_id = ?').run(channel, back.id)
        stmt('DELETE FROM gone_posts WHERE note_id = ?').run(e.id)
        changed.add(back.channel_id).add(channel)
        continue
      }
      // A note I put in the folder: a post from me. If the channel was all read, it stays so.
      const me = myIdentity()
      const maxId = stmt('SELECT MAX(id) FROM messages WHERE channel_id = ?', true).get(channel) as number | null
      const cursor = stmt('SELECT last_read_id FROM reads WHERE channel_id = ?', true).get(channel) as number | undefined
      const { lastInsertRowid } = stmt(
        `INSERT INTO messages (channel_id, author, author_name, author_icon, body, created_at, note_id, stored_at)
         VALUES (?, 'me', ?, ?, ?, ?, ?, ?)`,
      ).run(channel, me.name, me.emoji, body, postTime(e), e.id, Date.now())
      if (maxId === null || (cursor ?? 0) >= maxId)
        stmt(
          `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
           ON CONFLICT(channel_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
        ).run(channel, Number(lastInsertRowid))
      changed.add(channel)
    }

    // Deleted (or moved out of its channel's folder, or the folder's tag taken away): the post leaves the channel. It stays as a hidden row, so its
    // thread and links to it aren't lost, and comes back if the note does (gone_posts). One deleted in Nocha comes
    // back from the trash instead (trash.server.ts): a new note by its name is a new post.
    const trashed = new Set<number>()
    if (orphans.length)
      for (const posts of stmt('SELECT posts FROM trash', true).all() as string[]) for (const p of JSON.parse(posts) as { id: number }[]) trashed.add(p.id)
    for (const r of orphans) {
      if (present.has(r.note_id)) continue
      if (!trashed.has(r.id)) stmt('INSERT OR REPLACE INTO gone_posts (note_id, message_id, hidden_at) VALUES (?, ?, ?)').run(r.note_id, r.id, r.hidden_at)
      stmt('UPDATE messages SET note_id = NULL, hidden_at = COALESCE(hidden_at, ?) WHERE id = ?').run(Date.now(), r.id)
      changed.add(r.channel_id)
    }

    // A tagged folder that's gone (or untagged) takes its channel with it, once nothing in it is left to show: not
    // listed from then on, and deleted if it's not back in GONE_DAYS (setChannel doesn't wait). One with replies is kept.
    const gone = (stmt(`SELECT id, folder FROM channels WHERE id LIKE 'folder:%'`).all() as { id: string; folder: string | null }[]).filter(
      (c) =>
        !(c.folder && feedFolders.some((f) => f.toLowerCase() === c.folder!.toLowerCase())) &&
        !(c.folder && isUnread(c.folder)) &&
        !stmt('SELECT 1 FROM messages WHERE channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL').get(c.id),
    )
    const since = new Map((stmt('SELECT channel_id, gone_at FROM gone_channels').all() as { channel_id: string; gone_at: number }[]).map((r) => [r.channel_id, r.gone_at]))
    for (const id of since.keys())
      if (!gone.some((c) => c.id === id)) {
        stmt('DELETE FROM gone_channels WHERE channel_id = ?').run(id)
        changed.add(id)
      }
    for (const c of gone) {
      const at = since.get(c.id)
      const replies = stmt('SELECT 1 FROM messages WHERE channel_id = ? AND hidden_at IS NULL').get(c.id)
      if (replies || (c.id !== untagged && (at === undefined || Date.now() - at < GONE_DAYS * 86_400_000))) {
        if (at === undefined) {
          stmt('INSERT INTO gone_channels (channel_id, gone_at) VALUES (?, ?)').run(c.id, Date.now())
          changed.add(c.id)
        }
        continue
      }
      stmt('DELETE FROM saved WHERE channel_id = ?').run(c.id)
      stmt('DELETE FROM message_moves WHERE new_id IN (SELECT id FROM messages WHERE channel_id = ?)').run(c.id)
      stmt('UPDATE messages SET thread_id = NULL WHERE thread_id IN (SELECT id FROM messages WHERE channel_id = ?)').run(c.id)
      stmt('DELETE FROM messages WHERE channel_id = ?').run(c.id)
      stmt('DELETE FROM reads WHERE channel_id = ?').run(c.id)
      stmt('DELETE FROM channels WHERE id = ?').run(c.id)
      changed.add(c.id)
    }
  })()
  // Only once it went through: a sync that threw is tried again on the next call.
  synced.__feedsSyncedAt = version

  for (const c of changed) notify(c)
}

/**
 * Notes changed: sync the posts now, not on the next page load. The channels' events then go out
 * with the notes' one, and the page refreshes once; before, the refresh's own sync found the change
 * and announced it, and the page refreshed a second time (each save while typing in the Journal: twice
 * everything). After the current work (setImmediate): a job's post is written through its note, and
 * its row must be in place before a sync looks.
 */
const feedsHook = globalThis as unknown as { __feedsOnNotes?: boolean; __feedsPending?: boolean }
if (!feedsHook.__feedsOnNotes) {
  feedsHook.__feedsOnNotes = true
  bus.on('change', (e: { channel: string }) => {
    if (e.channel !== 'notes' || feedsHook.__feedsPending) return
    feedsHook.__feedsPending = true
    setImmediate(() => {
      feedsHook.__feedsPending = false
      try {
        syncFeeds()
      } catch (err) {
        console.error('feeds: sync after a notes change failed:', err)
      }
    })
  })
}
