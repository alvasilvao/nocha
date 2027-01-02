// Channels as folders of notes: keeping the posts in step with the files. Server only.
//
// A folder of the notes vault tagged as a channel (a `.channel` file in it, notes.server.ts) is a
// channel; every note directly in it is a post there. Jobs' channels are in Jobs/ (Jobs/Football →
// ~football), the Journal is the daily notes, wherever they are (postFolder), and any other folder can be tagged too (setChannel, in
// channel-folders.server.ts). The files are the truth: the message rows of those posts are their index
// (note_id), so unread state, threads, Catch up and search work as for any message. The tag names its
// channel, so a tagged folder moved or renamed keeps its channel, posts and read state.
//
// - A job's post that names a `note` is written to its channel's folder (job-notes.server.ts).
// - My edits to those notes, in Nocha or elsewhere, update the message in place and never make
//   it unread. A note I add to the folder becomes a post from me; a note I delete or move away
//   takes its post out of the channel; a note moved between folders moves channels (syncFeeds).
import fs from 'node:fs'
import path from 'node:path'
import { bus, notify } from './bus.server'
import { db, stmt } from './db.server'
import { NOTES_DIR, channelMarks, isUnread, markChanged, notesVersion, postFolder, refresh } from './notes.server'
import { parseDaily } from './periodic.server'
import { myIdentity } from './settings.server'
import { moveThreadNote } from './thread-notes.server'
import { anyUnread } from './unread.server'
import { slug } from '#/lib/names'

/** A channel id no channel has yet: folder:<name>, with a number if needed. */
export function freeChannelId(folder: string) {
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
    .filter((e) => postFolder(e.id) !== null && !isUnread(e.id))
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
  // Posts whose notes were renamed outside Nocha: their threads' notes follow.
  const renamed: [string, string][] = []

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
    const orphanByBody = new Map<string | null, Row[]>()
    for (const r of orphans) {
      const body = postBody(r)
      orphanByBody.set(body, [...(orphanByBody.get(body) ?? []), r])
    }
    const nameOf = (id: string) => id.slice(id.lastIndexOf('/') + 1)
    /** The post whose note this was: of several with its text, the one by its name, else one whose name is nowhere now. */
    const orphanOf = (id: string, body: string) => {
      const same = orphanByBody.get(body)
      if (!same) return undefined
      const names = same.length > 1 ? new Set(files.map((e) => nameOf(e.id))) : null
      const r = same.find((x) => nameOf(x.note_id) === nameOf(id)) ?? same.find((x) => !names?.has(nameOf(x.note_id))) ?? same[0]
      if (same.length === 1) orphanByBody.delete(body)
      else same.splice(same.indexOf(r), 1)
      return r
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
      const movedIn = orphanByBody.size ? files.filter((e) => postFolder(e.id) === folder && orphanByBody.has(text(e))) : []
      const from = movedIn.map((e) => orphanByBody.get(text(e))![0].channel_id)[0]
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
      const channel = channelOf.get(postFolder(e.id)!.toLowerCase())!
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
      const moved = orphanByBody.size ? orphanOf(e.id, body) : undefined
      if (moved) {
        stmt('UPDATE messages SET note_id = ?, channel_id = ?, hidden_at = NULL WHERE id = ?').run(e.id, channel, moved.id)
        stmt('UPDATE messages SET channel_id = ? WHERE thread_id = ?').run(channel, moved.id)
        renamed.push([moved.note_id, e.id])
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
      const news = anyUnread(channel)
      const { lastInsertRowid } = stmt(
        `INSERT INTO messages (channel_id, author, author_name, author_icon, body, created_at, note_id, stored_at)
         VALUES (?, 'me', ?, ?, ?, ?, ?, ?)`,
      ).run(channel, me.name, me.emoji, body, postTime(e), e.id, Date.now())
      if (!news)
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

  // After it: each is a rename of a note, which syncs again by itself.
  for (const [from, to] of renamed) moveThreadNote(from, to)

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
