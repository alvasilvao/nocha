// Posting messages. (The event bus that tells open pages about changes is in bus.server.ts.)
//
// PostInput is Nocha's only input format. Whatever posts (jobs, agents, scripts) builds
// it; Nocha never looks at where a message came from or how the poster stores its data.
// Documented for posters in web/README.md.
import fs from 'node:fs'
import path from 'node:path'
import { DM_CHANNEL } from '#/lib/dm'
import { prepareProposal } from './project-place.server'
import { notify } from './bus.server'
import { HttpError } from './http.server'
import { ROOT, db, stmt } from './db.server'
import { myIdentity } from './settings.server'
import { channelFolder } from './channel-folders.server'
import { writeJobNote } from './job-notes.server'
import { slug } from '#/lib/names'
import { CHANNEL_MARK, checkTitle, fileOf, markChanged, readNoteFile, writeAtomic } from './notes.server'
import { asAuthor, claimWrite } from './note-changes.server'
import { queuePush } from './push.server'
import { postTarget } from './notifications.server'
import { moveRuns } from './answer-runs.server'
import { appendToThreadNote } from './thread-notes.server'
import { UNREAD_POST } from './unread.server'
import { errorText } from '#/lib/errors'

type ChannelInfo = {
  name?: string // shown as #name (default: the channel id, slugged)
  icon?: string // emoji shown for the channel and its bot (default 🤖)
  label?: string // the channel bot's display name (default: the channel id)
  bot?: { label?: string; icon?: string } // who posts in it, if not the channel itself (a job's agent)
}

export type PostInput = {
  channel: string // channel id, created if missing
  channelInfo?: ChannelInfo // creates or updates how the channel and its bot are shown
  body: string // markdown
  author?: string // bot id or 'me'; defaults to the channel id (the channel's own bot)
  authorName?: string
  authorIcon?: string
  threadId?: number
  threadNote?: string // or reply in the thread of the post that is this note (e.g. 'Daily/2026-12-15')
  source?: string // poster's dedupe key: one message per source
  version?: string // which version of the source; a new version replaces the message
  meta?: Record<string, unknown> // e.g. { claudeSession } for replying to the bot later
  createdAt?: number // ms; default now
  note?: string // keep the post as a note: <channel's folder>/<note>.md in the notes vault (Jobs/Football/…)
}


/** A post that doesn't fit the format: refused for good (400), unlike a failure on Nocha's side. */
export class PostRejected extends HttpError {
  constructor(message: string) {
    super(message, 400)
  }
}

/** Checks a post against the format and returns it typed; throws a readable error if it doesn't fit. */
/** The Journal keeps the id it had as the Journal: posts to either name go to it. */
const channelId = (name: string) => (name === 'journal' ? 'daily' : name)

function parsePostInput(x: unknown): PostInput {
  const errors: string[] = []
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  const str = (k: string, required = false) => {
    const v = o[k]
    if (v === undefined || v === null) return required && errors.push(`${k} is required`), undefined
    if (typeof v !== 'string') return errors.push(`${k} must be a string`), undefined
    return v
  }
  const num = (k: string) => {
    const v = o[k]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'number' || !Number.isFinite(v)) return errors.push(`${k} must be a number`), undefined
    return v
  }
  const obj = (k: string) => {
    const v = o[k]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'object' || Array.isArray(v)) return errors.push(`${k} must be an object`), undefined
    return v as Record<string, unknown>
  }

  const channel = str('channel', true)
  const body = str('body', true)
  if (channel !== undefined && !channel.trim()) errors.push('channel is empty')
  if (body !== undefined && !body.trim()) errors.push('body is empty')
  const info = obj('channelInfo')
  let channelInfo: ChannelInfo | undefined
  if (info) {
    channelInfo = {}
    for (const k of ['name', 'icon', 'label'] as const) {
      const v = info[k]
      if (v === undefined || v === null) continue
      if (typeof v !== 'string') errors.push(`channelInfo.${k} must be a string`)
      else if (v.trim()) channelInfo[k] = v.trim()
    }
    const bot = info.bot
    if (bot !== undefined && bot !== null) {
      if (typeof bot !== 'object' || Array.isArray(bot)) errors.push('channelInfo.bot must be an object')
      else {
        channelInfo.bot = {}
        for (const k of ['label', 'icon'] as const) {
          const v = (bot as Record<string, unknown>)[k]
          if (v === undefined || v === null) continue
          if (typeof v !== 'string') errors.push(`channelInfo.bot.${k} must be a string`)
          else if (v.trim()) channelInfo.bot[k] = v.trim()
        }
      }
    }
  }
  const version = o.version
  const input: PostInput = {
    channel: channelId(channel!),
    channelInfo,
    body: body!,
    author: str('author'),
    authorName: str('authorName'),
    authorIcon: str('authorIcon'),
    threadId: num('threadId'),
    threadNote: str('threadNote'),
    source: str('source'),
    // A number is accepted too (e.g. a file's mtime); it's compared as text.
    version: typeof version === 'number' ? String(version) : str('version'),
    meta: obj('meta'),
    createdAt: num('createdAt'),
    note: str('note'),
  }
  if (input.note !== undefined) {
    try {
      input.note = checkTitle(input.note)
    } catch (e) {
      errors.push(`note: ${errorText(e)}`)
    }
    if (input.threadId !== undefined) errors.push('a reply in a thread can’t be a note')
  }
  if (input.threadNote !== undefined) {
    if (input.threadId !== undefined) errors.push('give threadId or threadNote, not both')
    if (input.note !== undefined) errors.push('a reply in a thread can’t be a note')
  }
  if (input.version !== undefined && input.source === undefined) errors.push('version needs a source')
  const known = new Set(Object.keys(input))
  for (const k of Object.keys(o)) if (!known.has(k)) errors.push(`unknown field ${k}`)
  if (errors.length) throw new PostRejected(errors.join('; '))
  return input
}

/**
 * The message a reply goes under: the one `threadId` names as it is now (a newer version, if one
 * replaced it), or the top of its thread if it's a reply itself. A reply to a message that isn't
 * there, or is in another channel, is refused (400): queued and retried, it would never fit.
 */
function threadOf(threadId: number, channelId: string) {
  const id = (stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(threadId) as number | undefined) ?? threadId
  const m = stmt('SELECT id, channel_id, thread_id FROM messages WHERE id = ?').get(id) as
    | { id: number; channel_id: string; thread_id: number | null }
    | undefined
  if (!m) throw new PostRejected(`threadId ${threadId}: no such message`)
  if (m.channel_id !== channelId) throw new PostRejected(`threadId ${threadId} is in another channel (${m.channel_id})`)
  return m.thread_id ?? m.id
}

/**
 * The post a reply by note goes under: the one in that note (its post in the channel). Refused (400)
 * if there's none: the note has no post there (yet), so a queued retry wouldn't fit either.
 */
function threadOfNote(noteId: string, channelId: string) {
  const m = stmt('SELECT id, channel_id FROM messages WHERE note_id = ? AND thread_id IS NULL AND hidden_at IS NULL').get(
    noteId,
  ) as { id: number; channel_id: string } | undefined
  if (!m) throw new PostRejected(`threadNote ${noteId}: no post for that note`)
  if (m.channel_id !== channelId) throw new PostRejected(`threadNote ${noteId} is in another channel (${m.channel_id})`)
  return m.id
}

/** `name`, or `name-2`, `name-3` … if another channel has it: the name is the channel's URL. */
function freeName(name: string, id: string) {
  const taken = stmt('SELECT 1 FROM channels WHERE name = ? AND id != ?')
  let n = name
  for (let i = 2; taken.get(n, id); i++) n = `${name}-${i}`
  return n
}

/** Creates the channel if missing; channelInfo, when given, updates how it and its bot are shown. */
function ensureChannel(id: string, info: ChannelInfo = {}) {
  stmt(
    `INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
  ).run(id, freeName(info.name ?? (slug(id) || id), id), info.icon ?? '🤖', info.label ?? id, Date.now())
  if (!info.name && !info.icon && !info.label && !info.bot) return
  const ch = stmt('SELECT name, icon, label, bot_label, bot_icon FROM channels WHERE id = ?').get(id) as {
    name: string
    icon: string
    label: string
    bot_label: string | null
    bot_icon: string | null
  }
  const next = { name: info.name ?? ch.name, icon: info.icon ?? ch.icon, label: info.label ?? ch.label }
  if (info.name && info.name !== ch.name) next.name = freeName(info.name, id)
  const bot = info.bot ? { label: info.bot.label ?? null, icon: info.bot.icon ?? null } : { label: ch.bot_label, icon: ch.bot_icon }
  if (next.name === ch.name && next.icon === ch.icon && next.label === ch.label && bot.label === ch.bot_label && bot.icon === ch.bot_icon) return
  stmt('UPDATE channels SET name = ?, icon = ?, label = ?, bot_label = ?, bot_icon = ? WHERE id = ?').run(
    next.name,
    next.icon,
    next.label,
    bot.label,
    bot.icon,
    id,
  )
  // The channel's own bot is shown as who posts in it now: its agent, else the channel itself.
  showBotAs(id, bot.label ?? next.label, bot.icon ?? next.icon)
}

/** A job's channel shown by its new name and icon at once, if it has one yet (it keeps its folder). */
export function showChannelAs(id: string, info: ChannelInfo) {
  if (stmt('SELECT 1 FROM channels WHERE id = ?').get(id)) ensureChannel(id, info)
}

/** Every message by this bot (a job: its posts, and its answers in any thread) shown with this name and icon. */
export function showBotAs(author: string, name: string, icon: string) {
  if (author === 'me') return
  stmt('UPDATE messages SET author_name = ?, author_icon = ? WHERE author = ? AND (author_name != ? OR author_icon IS NOT ?)').run(
    name,
    icon,
    author,
    name,
    icon,
  )
}

/**
 * Inserts a message and returns its id. A repeat of the same source and version only merges
 * meta; a new version of a source replaces the old message (its thread moves over).
 *
 * With `note`, the post is a note in the channel's folder (Jobs/<folder>/<note>.md for a job's) and the
 * message is that note's entry: a new version rewrites the note, keeping my edits if I made any
 * (job-notes.server.ts). A post already in Nocha as a message becomes a note when it's sent again
 * with `note`.
 */
export function postMessage(raw: PostInput | unknown, opts: { quiet?: boolean } = {}): number {
  const input = parsePostInput(raw)
  const channelId = input.channel
  // Before ensureChannel: a refused reply mustn't create or change its channel.
  const threadId =
    input.threadId !== undefined
      ? threadOf(input.threadId, channelId)
      : input.threadNote !== undefined
        ? threadOfNote(input.threadNote, channelId)
        : null
  ensureChannel(channelId, input.channelInfo)
  const ch = stmt('SELECT icon, label, folder, bot_label, bot_icon FROM channels WHERE id = ?').get(channelId) as {
    icon: string
    label: string
    folder: string | null
    bot_label: string | null
    bot_icon: string | null
  }
  const author = input.author ?? channelId
  const isChannelBot = author === channelId
  if (threadId && isChannelBot && channelId === DM_CHANNEL && input.meta?.projectProposal) {
    try {
      const { proposal, review } = prepareProposal(input.meta.projectProposal)
      input.meta = { ...input.meta, projectProposal: proposal }
      input.body += review
    } catch (e) {
      // projectResult: its agent is told why with my next message.
      input.meta = { ...input.meta, projectProposal: null, projectResult: true }
      input.body += '\n\nI couldn’t prepare this project. ' + errorText(e) + ' Ask me for a revised plan.'
    }
  }
  const version = input.version ?? null

  const by = `${ch.icon} ${ch.label}`

  // The note is written inside the transaction (its text goes in the message). If the transaction
  // fails, the note is put back as it was: left there, the next syncFeeds would take it for a note
  // I wrote, and post it as mine. A channel folder made for it goes too, if it's still empty.
  const undo: (() => void)[] = []
  const writeNote = (noteId: string, body: string, lastJobHash: string | null) => {
    const file = fileOf(noteId)
    const before = readNoteFile(noteId)
    undo.push(() => {
      if (before === null) asAuthor(author, 'run', () => (claimWrite(file, null), fs.rmSync(file, { force: true })))
      else asAuthor(author, 'run', () => writeAtomic(file, before))
      if (!ch.folder)
        try {
          // Made for this post: its channel tag goes with it.
          fs.rmSync(path.join(path.dirname(file), CHANNEL_MARK), { force: true })
          fs.rmdirSync(path.dirname(file)) // only if empty
        } catch {}
      markChanged()
    })
    // The post's note is the poster's (a job's: its name), and so is putting it back.
    return asAuthor(author, 'run', () => writeJobNote(noteId, body, lastJobHash, by))
  }

  // Whether this post added a row (a first post, a new version, a reply), not just merged meta into
  // the same version: only those push and go into a thread's note.
  let inserted = false
  // Whether anything pages show changed (a row added, meta that's different, a note written): only
  // then are open pages told. A job reposting what it posted before (nocha-sync does each run) isn't news.
  let changed = false
  let id: number
  try {
    id = db.transaction(() => {
      const folder = input.note ? channelFolder(channelId) : ''
      const noteId = input.note ? (folder ? `${folder}/${input.note}` : input.note) : null
      if (input.source || noteId) {
        type Old = {
          id: number
          source: string | null
          source_version: string | null
          meta: string | null
          note_id: string | null
          job_hash: string | null
          hidden_at: number | null
        }
        const cols = 'id, source, source_version, meta, note_id, job_hash, hidden_at'
        // The message this one replaces: the same source, or else the post already in that note.
        const old = ((input.source && stmt(`SELECT ${cols} FROM messages WHERE source = ?`).get(input.source)) ||
          (noteId && stmt(`SELECT ${cols} FROM messages WHERE note_id = ?`).get(noteId))) as Old | undefined
        if (old && input.source && old.source === input.source && old.source_version === version) {
          if (input.meta) {
            const merged = JSON.stringify({ ...JSON.parse(old.meta ?? '{}'), ...input.meta })
            if (merged !== (old.meta ?? '{}')) {
              stmt('UPDATE messages SET meta = ? WHERE id = ?').run(merged, old.id)
              changed = true
            }
          }
          // Sent before as a plain message, now as a note: write the note. (Not for one I hid, or
          // whose note I deleted: that would bring it back.)
          if (noteId && !old.note_id && old.hidden_at === null) {
            const { content, jobHash } = writeNote(noteId, input.body, null)
            stmt('UPDATE messages SET note_id = ?, job_hash = ?, body = ? WHERE id = ?').run(noteId, jobHash, content, old.id)
            changed = true
          }
          return old.id
        }
        let body = input.body
        let jobHash: string | null = null
        if (noteId) ({ content: body, jobHash } = writeNote(noteId, input.body, old?.job_hash ?? null))
        if (old) stmt('UPDATE messages SET source = NULL, note_id = NULL WHERE id = ?').run(old.id)
        // Another post in that note (a job renamed its source): the note is this one's now.
        if (noteId) stmt('UPDATE messages SET note_id = NULL, hidden_at = COALESCE(hidden_at, ?) WHERE note_id = ?').run(Date.now(), noteId)
        const newId = insert(body, noteId, jobHash)
        if (old) {
          stmt('UPDATE messages SET thread_id = ? WHERE thread_id = ?').run(newId, old.id)
          stmt('UPDATE OR REPLACE thread_reads SET thread_id = ? WHERE thread_id = ?').run(newId, old.id)
          // Saved items follow too; a to-do keeps its copy of the old body.
          stmt('UPDATE saved SET message_id = ? WHERE message_id = ?').run(newId, old.id)
          // So do reactions, a reminder, a draft reply and the previews taken off.
          stmt('UPDATE OR IGNORE hidden_previews SET message_id = ? WHERE message_id = ?').run(newId, old.id)
          stmt('UPDATE OR IGNORE reactions SET message_id = ? WHERE message_id = ?').run(newId, old.id)
          stmt('UPDATE OR IGNORE reminders SET message_id = ? WHERE message_id = ?').run(newId, old.id)
          stmt('UPDATE OR IGNORE drafts SET thread_id = ? WHERE thread_id = ?').run(newId, old.id)
          // And its reminder on the Reminders page: read when the new one is.
          stmt('UPDATE notifications SET target = ? WHERE target = ?').run(postTarget(newId), postTarget(old.id))
          moveRuns(old.id, newId)
          // Links to the old id (/messages/<id>) follow to the new one, also those that pointed further back.
          stmt('UPDATE message_moves SET new_id = ? WHERE new_id = ?').run(newId, old.id)
          stmt('INSERT OR REPLACE INTO message_moves (old_id, new_id) VALUES (?, ?)').run(old.id, newId)
          stmt('DELETE FROM messages WHERE id = ?').run(old.id)
        }
        return newId
      }
      return insert(input.body, null, null)
    })()
  } catch (e) {
    for (const u of undo.reverse())
      try {
        u()
      } catch (err) {
        console.error('post: couldn’t put a note back:', err)
      }
    throw e
  }

  function insert(body: string, noteId: string | null, jobHash: string | null) {
    const me = author === 'me' ? myIdentity() : null
    const { lastInsertRowid } = stmt(
        `INSERT INTO messages (channel_id, thread_id, author, author_name, author_icon, body, created_at, source, source_version, meta,
           note_id, job_hash, stored_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        channelId,
        threadId,
        author,
        input.authorName ?? (me ? me.name : isChannelBot ? (ch.bot_label ?? ch.label) : author),
        input.authorIcon ?? (me ? me.emoji : isChannelBot ? (ch.bot_icon ?? ch.icon) : '🤖'),
        body,
        input.createdAt ?? Date.now(),
        input.source ?? null,
        version,
        input.meta ? JSON.stringify(input.meta) : null,
        noteId,
        jobHash,
        Date.now(),
      )
    inserted = changed = true
    return Number(lastInsertRowid)
  }

  if (changed && !opts.quiet) notify(channelId)
  if (inserted && threadId !== null) appendToThreadNote(id)
  if (inserted) queuePush(id)
  return id
}

/** Messages shown per channel in Catch up; the rest stay unread for the next pass. */
const CATCH_UP_MAX = 50

// ── Reading ─────────────────────────────────────────────────────────────────────────────

/** A message as the pages read it. */
export type MessageRow = {
  id: number
  channel_id: string
  author: string
  author_name: string
  author_icon: string | null
  body: string
  created_at: number
  note_id: string | null
  meta?: string | null
  thread_id?: number | null // set on replies (thread pages read it; channel pages only read posts)
}

/** Messages a channel page shows: the latest this many. */
const CHANNEL_LATEST = 100
/** And at most this many in all, when it's opened at an older message. */
const CHANNEL_MAX = 1000

/**
 * A channel's messages, oldest first: the latest CHANNEL_LATEST, or, opened at an older message
 * (`from`: a link from search or a to-do), everything from that message on, up to CHANNEL_MAX. The
 * message linked to is always there; past CHANNEL_MAX the newest are left out (the page marks
 * read only what it has, so they stay unread).
 */
export function channelMessages(channelId: string, from?: number, latest = CHANNEL_LATEST, max = CHANNEL_MAX) {
  const visible = 'channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL'
  const oldestOfLatest =
    (stmt(`SELECT MIN(id) FROM (SELECT id FROM messages WHERE ${visible} ORDER BY id DESC LIMIT ?)`, true).get(channelId, latest) as
      | number
      | null) ?? 0
  return stmt(
    `SELECT id, channel_id, author, author_name, author_icon, body, created_at, note_id, meta FROM messages
     WHERE ${visible} AND id >= ? ORDER BY id LIMIT ?`,
  ).all(channelId, Math.min(from ?? Infinity, oldestOfLatest), max) as MessageRow[]
}

/**
 * Every unmuted channel with unread messages, most recently updated first: its first `max` unread
 * messages, how many there are in all, and `upToId`, what "Mark read" marks read: the last message
 * shown (the last unread one when they all fit), never one that wasn't shown.
 */
export function unreadByChannel(max = CATCH_UP_MAX) {
  const channels = stmt(
      `SELECT c.id, c.name, c.icon, COUNT(*) AS unread
       FROM messages m JOIN channels c ON c.id = m.channel_id
       WHERE c.muted = 0 AND ${UNREAD_POST}
       GROUP BY c.id ORDER BY MAX(m.id) DESC`,
    )
    .all() as { id: string; name: string; icon: string; unread: number }[]
  const first = stmt(
    `SELECT id, channel_id, author, author_name, author_icon, body, created_at, note_id, meta FROM messages m
     WHERE m.channel_id = ? AND ${UNREAD_POST} ORDER BY m.id LIMIT ?`,
  )
  return channels.map(({ unread, ...channel }) => {
    const messages = first.all(channel.id, max) as MessageRow[]
    return { channel, messages, unread, upToId: messages[messages.length - 1].id }
  })
}

// Posts that bin/post couldn't deliver (nocha down) wait in state/outbox/*.json, in the same format.
const OUTBOX = path.join(ROOT, 'state', 'outbox')

let lastDrain = 0

/**
 * Delivers queued posts; at most every 5 s unless forced. A post that doesn't fit the format (or
 * isn't JSON) is set aside as .failed; any other error leaves it queued for the next drain. Never
 * throws: pages call this before they load. (Posters write the file under another name and rename
 * it to .json, so a half-written post is never read: lib/nocha_client.py.)
 */
export function drainOutbox(force = false) {
  if (!force && Date.now() - lastDrain < 5000) return
  lastDrain = Date.now()
  let files: string[]
  try {
    files = fs.readdirSync(OUTBOX).filter((f) => f.endsWith('.json')).sort()
  } catch {
    return // no outbox yet
  }
  for (const f of files) {
    const p = path.join(OUTBOX, f)
    try {
      let msg: unknown
      try {
        msg = JSON.parse(fs.readFileSync(p, 'utf8'))
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue // delivered by another drain
        throw new PostRejected(`not JSON: ${errorText(e)}`)
      }
      postMessage(msg)
      fs.rmSync(p, { force: true })
    } catch (e) {
      console.error(`outbox: ${f}:`, e)
      if (!(e instanceof PostRejected)) continue // Nocha's problem (busy, disk): try again next time
      try {
        fs.renameSync(p, p.replace(/\.json$/, '.failed'))
      } catch {}
    }
  }
}

/** Drain the outbox every 15 s in the background, so queued posts show up live. */
export function startOutboxDrain() {
  const g = globalThis as unknown as { __nochaDrainTimer?: NodeJS.Timeout }
  // unref: a timer mustn't keep the process alive when the server stops.
  g.__nochaDrainTimer ??= setInterval(() => drainOutbox(true), 15_000).unref()
}
