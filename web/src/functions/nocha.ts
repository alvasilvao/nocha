// Server functions used by the pages. Bodies run on the server only.
import { markSeen, newNotesSeen, newRunCount, newRuns, type NewRun } from '#/server/notes-new.server'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { db, stmt } from '#/server/db.server'
import { links, preview, renderMarkdown, shortUrl } from '#/server/markdown.server'
import { voiceProvider } from '#/server/voice-providers.server'
import { channelMessages, drainOutbox, unreadByChannel } from '#/server/messages.server'
import { renameMyPosts } from '#/server/me.server'
import { notify } from '#/server/bus.server'
import { syncFeeds } from '#/server/feeds.server'
import { fillHues } from '#/server/hues.server'
import { savedState, shortWhen, toMessage } from '#/server/message-view.server'
import { draftCount } from '#/server/drafts.server'
import { lateCutoff, storedAt } from '#/server/late.server'
import { readLaterNotifications, readReplyNotifications, setNotificationsRead, unreadNotifications } from '#/server/notifications.server'
import { UNREAD_REPLY, agentMarks, markThreadsRead, threadInfo, unreadThreadCount } from '#/server/threads.server'
import { setReaction as setReactionRow } from '#/server/reactions.server'
import { DUE_REMINDER, clearDueReminders, noteReminders, setReminder as setReminderRow } from '#/server/reminders.server'
import type { AgentMark, ThreadInfo } from '#/server/threads.server'
import { allTodos, currentMessageId, fieldsOf } from '#/server/todos.server'
import { refreshTitle } from '#/server/link-titles.server'
import { previewOfUrl, setPreviewHidden } from '#/server/link-previews.server'
import { articleOf, saveArticle } from '#/server/article.server'
import { isToRead, noteSaved, saveLink, setArchived, unnoteSaved, setSavedReminder as setSavedReminderRow } from '#/server/later.server'
import { checkUpdate, cleanSettings } from '#/lib/settings'
import { DEFAULT_AGENT, DM_CHANNEL, OLD_DM_CHANNEL, agentOfDm } from '#/lib/dm'
import { timelineOrder, ymd } from '#/lib/dates'
import { folders, replyCommand } from '#/server/paths.server'
import type { Settings } from '#/lib/settings'
import { signedInHere } from '#/server/access.server'
import { setupSteps } from '#/server/setup.server'
import { updateRow } from '#/server/update.server'
import { searchPosts } from '#/server/search.server'
import { CHANNEL_ORDER, STAR_KINDS, orderChannels as orderChannelRows, orderStars as orderStarRows, setStar, stars } from '#/server/stars.server'
import type { Star } from '#/server/stars.server'

export type { Star, StarKind } from '#/server/stars.server'
export type { LinkPreview } from '#/server/link-previews.server'
import type { LinkPreview } from '#/server/link-previews.server'

/** Who a channel is a DM with (lib/dm.ts), or null for a channel. */
const dmOf = (id: string, label: string | null, icon: string | null): ChannelSummary['dm'] =>
  agentOfDm(id) !== null ? { label: label ?? DEFAULT_AGENT.label, icon: icon ?? DEFAULT_AGENT.icon } : null

export type ChannelSummary = {
  id: string
  name: string
  icon: string
  hue: number // avatar tint of the channel and its bot (lib/avatar-hue.ts)
  unread: number
  lastAt: number | null
  lastWhen: string
  lastPreview: string
  starred: boolean // in Starred, on top, instead of in Channels
  muted: boolean // unread still counted per channel, but left out of totals and Catch up
  push: boolean // 🔔: new messages send a push notification (if not muted)
  /** A direct message with an agent (under DM agents on Home, not Channels; lib/dm.ts): who it's with. */
  dm: { label: string; icon: string } | null
}

export type Message = {
  id: number
  author: string
  authorName: string
  authorIcon: string | null
  html: string
  createdAt: number
  time: string
  day: string
  todo: boolean // an open to-do in the notes links to it
  savedUrls: string[] // its links that are on the Read later list (open)
  noteId: string | null // the note it is (a post in a channel's folder), to edit it in place
  noteBody: string | null // the note's text and its hash (what an edit is saved over)
  noteHash: string | null
  /** When noteBody was read, to order versions (lib/note-version.ts). */
  noteAt: number
  thread?: ThreadInfo // on a channel page: replies, unread answers, whether it takes replies, answering
  isReply: boolean // a reply in a thread (no reminders on those)
  reactions: string[] // my emoji reactions, in the order added
  /** On a message of mine an agent answers (channel and thread pages): how that's going. */
  agentMark?: AgentMark
  /** "Remind me": when it comes back; due: it has (shown as a reminder until I see its channel). */
  reminder: { dueAt: number; due: boolean } | null
  /** Cards for its links (one or two of them), once their pages were looked at (server/link-previews.server.ts). */
  previews: LinkPreview[]
}

/** New answers in threads over unmuted channels. */
const unreadAnswers = () =>
  stmt(`SELECT COUNT(*) FROM messages t JOIN channels c ON c.id = t.channel_id WHERE c.muted = 0 AND ${UNREAD_REPLY}`, true)
    .get() as number

/** Whether any thread has a reply: the Threads row shows from then on. */
const anyThread = () =>
  !!stmt('SELECT 1 FROM messages WHERE thread_id IS NOT NULL AND hidden_at IS NULL LIMIT 1', true).get()

export const getSidebar = createServerFn({ method: 'GET' }).handler(async () => {
  drainOutbox()
  syncFeeds()
  fillHues()
  const rows = stmt(
      `SELECT c.id, c.name, c.icon, c.hue, c.muted, c.push, c.bot_label, c.bot_icon,
         (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL AND m.hidden_at IS NULL
            AND m.id > COALESCE(r.last_read_id, 0))
         -- and its posts whose reminder came due (reminders.server.ts)
         + (SELECT COUNT(*) FROM reminders rm JOIN messages rp ON rp.id = rm.message_id
              WHERE rp.channel_id = c.id AND ${DUE_REMINDER}) AS unread,
         (SELECT MAX(created_at) FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL
            AND m.hidden_at IS NULL) AS lastAt,
         (SELECT body FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL AND m.hidden_at IS NULL
            ORDER BY id DESC LIMIT 1) AS lastBody
       FROM channels c LEFT JOIN reads r ON r.channel_id = c.id
       WHERE c.id NOT IN (SELECT channel_id FROM gone_channels)
       ORDER BY ${CHANNEL_ORDER}`,
    )
    .all() as {
    id: string
    name: string
    icon: string
    hue: number
    muted: number
    push: number
    bot_label: string | null
    bot_icon: string | null
    unread: number
    lastAt: number | null
    lastBody: string | null
  }[]

  // In your order (stars.server.ts): an unread channel stays in its place, marked by its count.
  const starred = stars()
  const starredChannels = new Set(starred.filter((s) => s.kind === 'channel').map((s) => s.ref))
  const channels: ChannelSummary[] = rows.map(({ lastBody, bot_label, bot_icon, ...c }) => ({
    ...c,
    dm: dmOf(c.id, bot_label, bot_icon),
    starred: starredChannels.has(c.id),
    muted: c.muted === 1,
    push: c.push === 1,
    lastWhen: c.lastAt ? shortWhen(c.lastAt) : '',
    lastPreview: lastBody ? preview(lastBody) : 'No messages yet',
  }))

  const openList = (kind: SavedKind) =>
    stmt(`SELECT COUNT(*) AS n, (SELECT COALESCE(page_title, title, body) FROM saved WHERE kind = ? AND done_at IS NULL
                  AND archived_at IS NULL ORDER BY COALESCE(reminded_at, created_at) DESC, id DESC LIMIT 1) AS latest
                FROM saved WHERE kind = ? AND done_at IS NULL AND archived_at IS NULL`)
      .get(kind, kind) as { n: number; latest: string | null }
  // To-dos are checkboxes in the notes (server/todos.server.ts); the saved table only holds Read later now.
  // The badge counts what's on your plate now: open ones due today or before, and ones with no 📅 day.
  const today = ymd(new Date())
  const openTodos = allTodos().filter((t) => {
    if (t.done) return false
    const day = fieldsOf(t).day
    return day === null || day <= today // 'YYYY-MM-DD' strings sort as days do
  })
  const read = openList('read')

  return {
    channels,
    // The daily notes' folder (nocha.toml's [folders]): the page names today's note with it (lib/dates.ts).
    dailyFolder: folders().daily,
    // Whether something answers replies and runs jobs (nocha.toml's `reply`): Schedule shows only then.
    runner: replyCommand() !== null,
    // Whether voice works (a provider set up and chosen, Settings → Voice): the mic shows only then.
    voice: !!voiceProvider(),
    // Starred, in order: channels by id, folders and notes by path (the panel leaves out any gone since).
    stars: starred,
    // Notes' reminders, by note: their menus show the time.
    noteReminders: noteReminders(),
    // The app badge: new posts and new thread answers (as push.server's unreadTotal).
    totalUnread: channels.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) + unreadAnswers(),
    // Runs (a job's, Claude's, a stretch outside Nocha) that changed notes I haven't seen: New in notes' count.
    newNotes: newRunCount(),
    // Threads with new answers: the Threads row's count (a thread answer isn't channel unread).
    threads: { unread: unreadThreadCount(), any: anyThread() },
    // Replies typed and not sent: the Drafts row.
    drafts: draftCount(),
    todo: { open: openTodos.length, latest: openTodos.at(-1)?.text ?? null },
    readLater: { open: read.n, latest: read.latest },
    // What's left to set up, and what's done: Finish setting up, on top of the list.
    setup: setupSteps(getRequest()),
    // A new version of Nocha to install, or one going in: a row on top of the list.
    update: updateRow(),
    // This device signed in with a passkey: your menu has Sign out.
    signedIn: signedInHere(getRequest()),
    // Unread notifications: the bell's dot.
    notifications: unreadNotifications(),
  }
})

export type ChannelPage = {
  channel: { id: string; name: string; icon: string; silent: boolean; dm: ChannelSummary['dm'] } // silent: no notifications (off, or muted)
  messages: Message[]
  /** Notes in the channel's folder that aren't named by a date: standing notes, shown on top, out of the timeline. */
  pinned: Message[]
  lastReadId: number
}

/** A post in the timeline: not a note, or a note named by its date ('2026-12-14', '2026-12-14 Ride'). */
const onTimeline = (noteId: string | null) => !noteId || /^\d{4}-\d{2}-\d{2}/.test(noteId.slice(noteId.lastIndexOf('/') + 1))

/**
 * A channel by its name (its URL: /c/football), with its messages (channelMessages: the latest, or
 * from an older one linked to). Given the channel's id instead (an old URL), it
 * returns only `redirectTo`, the name to go to.
 */
export const getChannel = createServerFn({ method: 'GET' })
  .validator((d: { name: string; from?: number }) => ({ name: String(d.name), from: d.from ? Number(d.from) : undefined }))
  .handler(async ({ data: { name, from } }): Promise<ChannelPage | { redirectTo: string } | null> => {
    drainOutbox()
    syncFeeds()
    const row = stmt('SELECT id, name, icon, muted, push, bot_label, bot_icon FROM channels WHERE name = ?').get(name) as
      | { id: string; name: string; icon: string; muted: number; push: number; bot_label: string | null; bot_icon: string | null }
      | undefined
    if (!row) {
      if (name === OLD_DM_CHANNEL) return { redirectTo: DM_CHANNEL } // an old link
      const byId = stmt('SELECT name FROM channels WHERE id = ?', true).get(name) as string | undefined
      return byId ? { redirectTo: byId } : null
    }
    const { id, muted, push, bot_label, bot_icon, ...rest } = row
    const channel = { id, ...rest, silent: muted === 1 || push !== 1, dm: dmOf(id, bot_label, bot_icon) }
    const lastReadId =
      (stmt('SELECT last_read_id FROM reads WHERE channel_id = ?', true).get(id) as number | undefined) ?? 0
    const saved = savedState()
    const all = timelineOrder(channelMessages(id, from)).map(toMessage(saved))
    const messages = all.filter((m) => onTimeline(m.noteId))
    const pinned = (
      stmt(
          `SELECT id, author, author_name, author_icon, body, created_at, note_id, meta FROM messages
           WHERE channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL AND note_id IS NOT NULL ORDER BY note_id`,
        )
        .all(id) as Parameters<ReturnType<typeof toMessage>>[0][]
    )
      .filter((r) => !onTimeline(r.note_id))
      .map(toMessage(saved))
    const threads = threadInfo([...pinned, ...messages].map((m) => m.id))
    for (const m of [...pinned, ...messages]) m.thread = threads.get(m.id)
    const marks = agentMarks([...pinned, ...messages].filter((m) => m.author === 'me').map((m) => m.id))
    for (const m of [...pinned, ...messages]) m.agentMark = marks.get(m.id)
    // Its due reminders are done once the page shows them (c.$channel.tsx), not here: this also
    // runs for a preload (an unread channel in view in the sidebar), which isn't seeing them.
    return { channel, messages, pinned, lastReadId }
  })

/**
 * Moves a channel's read cursor: everything up to and including lastReadId counts as read. Only
 * forward (read further elsewhere since, or a Catch up card with only reminders: 0), unless back
 * (Mark unread from here).
 */
export const setReadCursor = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; lastReadId: number; back?: boolean }) => {
    const lastReadId = Number(d.lastReadId)
    if (!Number.isSafeInteger(lastReadId) || lastReadId < 0) throw new Error('lastReadId must be a message id')
    return { channelId: String(d.channelId), lastReadId, back: d.back === true }
  })
  .handler(async ({ data }) => {
    if (!stmt('SELECT 1 FROM channels WHERE id = ?').get(data.channelId)) throw new Error('No such channel')
    if (data.back) setCursor(data.channelId, data.lastReadId)
    else cursorForward(data.channelId, data.lastReadId)
    return { ok: true }
  })

/** A channel's newest message (up to `before`, for a change sent late), 0 if none. */
const latestId = (channelId: string, before?: number) =>
  ((before === undefined
    ? stmt('SELECT MAX(id) FROM messages WHERE channel_id = ?', true).get(channelId)
    : stmt(`SELECT MAX(id) FROM messages m WHERE channel_id = ? AND ${storedAt()} <= ?`, true).get(channelId, before)) as number | null) ?? 0

/**
 * Everything read: channels, threads, reminders, notifications, and (unless notes: false, Catch
 * up's) New in notes. `at`: when it was asked for (the outbox's time): sent late, what came since
 * stays unread (server/late.server.ts).
 */
export const markAllRead = createServerFn({ method: 'POST' })
  .validator((d: { notes?: boolean; at?: number } | undefined) => ({ notes: d?.notes !== false, before: lateCutoff(d?.at) }))
  .handler(async ({ data: { notes, before } }) => {
    markThreadsRead(undefined, before)
    clearDueReminders(undefined, before)
    setNotificationsRead('all', true, Date.now(), before)
    if (notes) markSeen(newNotesSeen(before))
    db.transaction(() => {
      for (const { id } of stmt('SELECT id FROM channels').all() as { id: string }[]) cursorForward(id, latestId(id, before))
    })()
    return { ok: true }
  })

/** Where a message is now (/m/<id> links): its channel, and its id after any newer version replaced it. */
export const findMessage = createServerFn({ method: 'GET' })
  .validator((id: number) => Number(id))
  .handler(async ({ data }) => {
    const id = currentMessageId(data)
    const row = stmt(
        `SELECT c.name, m.thread_id AS thread FROM messages m JOIN channels c ON c.id = m.channel_id
         WHERE m.id = ? AND m.hidden_at IS NULL`,
      )
      .get(id) as { name: string; thread: number | null } | undefined
    // A reply: its thread, at it.
    return row ? { channel: row.name, id, thread: row.thread } : null
  })

// ── Channel menu ─────────────────────────────────────────────────────────────────────────

/** A channel's read cursor set to exactly this (back too: Mark unread). */
function setCursor(channelId: string, lastReadId: number) {
  stmt(
    `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(channel_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
  ).run(channelId, lastReadId)
}

/** A channel's read cursor moved forward to this, never back. */
function cursorForward(channelId: string, lastReadId: number) {
  stmt(
    `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(channel_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
  ).run(channelId, lastReadId)
}

/**
 * Everything in the channel read (read: true), or its latest message unread again (read: false).
 * `at`: when it was asked for: sent late (server/late.server.ts), what came since stays unread.
 */
export const markChannel = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; read: boolean; at?: number }) => ({
    channelId: String(d.channelId),
    read: Boolean(d.read),
    before: lateCutoff(d.at),
  }))
  .handler(async ({ data }) => {
    const latest =
      (stmt(`SELECT MAX(id) FROM messages WHERE channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL`, true)
        .get(data.channelId) as number | null) ?? 0
    if (!latest) return { ok: true }
    if (data.read) {
      // Posts only: its threads keep their own read state (Threads page).
      cursorForward(data.channelId, latestId(data.channelId, data.before))
      clearDueReminders(data.channelId, data.before)
      // But its reply notifications are read: the channel was dealt with (the Threads row still counts them).
      readReplyNotifications(data.channelId, Date.now(), data.before)
    } else {
      setCursor(data.channelId, latest - 1)
    }
    notify(data.channelId)
    return { ok: true }
  })

/**
 * Mutes a channel (left out of unread totals and Catch up), or turns its push
 * notifications (🔔) on or off.
 */
export const setChannelFlag = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; flag: 'muted' | 'push'; on: boolean }) => {
    if (d.flag !== 'muted' && d.flag !== 'push') throw new Error('Unknown flag')
    return { channelId: String(d.channelId), flag: d.flag, on: Boolean(d.on) }
  })
  .handler(async ({ data }) => {
    // flag is one of two fixed column names (checked above), never user text.
    stmt(`UPDATE channels SET ${data.flag} = ? WHERE id = ?`).run(data.on ? 1 : 0, data.channelId)
    notify(data.channelId)
    return { ok: true }
  })

// ── Side panel order: Starred and Channels (server/stars.server.ts) ──────────────────────

const checkStar = (d: Star): Star => {
  if (!STAR_KINDS.includes(d?.kind)) throw new Error('Unknown kind')
  const ref = String(d.ref ?? '')
  if (!ref) throw new Error('Nothing to star')
  return { kind: d.kind, ref }
}

/** Stars a channel, folder or note (it goes to the end of Starred), or unstars it. */
export const setStarred = createServerFn({ method: 'POST' })
  .validator((d: Star & { on: boolean }) => ({ ...checkStar(d), on: Boolean(d.on) }))
  .handler(async ({ data: { on, ...star } }) => {
    setStar(star, on)
    notify('sidebar')
    return { ok: true }
  })

/** Starred in the order dragged. */
export const orderStars = createServerFn({ method: 'POST' })
  .validator((d: Star[]) => {
    if (!Array.isArray(d)) throw new Error('Expected a list')
    return d.map(checkStar)
  })
  .handler(async ({ data }) => {
    orderStarRows(data)
    notify('sidebar')
    return { ok: true }
  })

/** Channels in the order dragged (ids); one id alone moves that channel to the top. */
export const orderChannels = createServerFn({ method: 'POST' })
  .validator((d: string[]) => {
    if (!Array.isArray(d)) throw new Error('Expected a list')
    return d.map(String)
  })
  .handler(async ({ data }) => {
    orderChannelRows(data)
    notify('sidebar')
    return { ok: true }
  })

/** Hides a message (hidden: true) or brings it back. */
export const setMessageHidden = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; hidden: boolean }) => ({ messageId: Number(d.messageId), hidden: Boolean(d.hidden) }))
  .handler(async ({ data }) => {
    const m = messageById(data.messageId)
    if (!m) throw new Error('No such message')
    stmt('UPDATE messages SET hidden_at = ? WHERE id = ?').run(data.hidden ? Date.now() : null, m.id)
    notify(m.channel_id)
    return { ok: true }
  })

// ── Search ───────────────────────────────────────────────────────────────────────────────

export type { SearchHit } from '#/server/search.server'

/** Messages for Search: words and filters (server/search.server.ts). */
export const searchMessages = createServerFn({ method: 'GET' })
  .validator((q: string) => String(q ?? '').slice(0, 200))
  .handler(async ({ data: q }) => searchPosts(q))

export type CatchUpChannel = {
  kind: 'channel'
  channel: { id: string; name: string; icon: string }
  messages: Message[]
  unread: number // all unread posts in the channel; more than messages.length when they didn't all fit
  upToId: number // "Mark read" marks up to here: the last post shown, never one not shown (0: none)
  reminders: Message[] // posts whose reminder came due ("Mark read" clears them)
}

export type CatchUpCard = CatchUpChannel
export type { NewRun }

/**
 * Every channel with unread posts or due reminders, most recently updated first, with (the first
 * 50 of) those posts and the reminders. New thread answers aren't here: they're on the Threads page;
 * nor notes others changed: they're on New in notes (getNotesNews).
 */
export const getCatchUp = createServerFn({ method: 'GET' }).handler(async (): Promise<CatchUpCard[]> => {
  drainOutbox()
  syncFeeds()
  const toMsg = toMessage(savedState())
  const cards = unreadByChannel().map((c): CatchUpChannel => ({ kind: 'channel', ...c, messages: c.messages.map(toMsg), reminders: [] }))
  const due = stmt(
      `SELECT m.id, m.author, m.author_name, m.author_icon, m.body, m.created_at, m.note_id, m.meta, m.channel_id, c.name, c.icon
       FROM reminders rm JOIN messages m ON m.id = rm.message_id JOIN channels c ON c.id = m.channel_id
       WHERE ${DUE_REMINDER} ORDER BY rm.due_at`,
    )
    .all() as (Parameters<typeof toMsg>[0] & { channel_id: string; name: string; icon: string })[]
  for (const r of due) {
    let card = cards.find((c) => c.channel.id === r.channel_id)
    if (!card) {
      // A channel with only reminders: first, they're what I asked to see again.
      card = { kind: 'channel', channel: { id: r.channel_id, name: r.name, icon: r.icon }, messages: [], unread: 0, upToId: 0, reminders: [] }
      cards.unshift(card)
    }
    card.reminders.push(toMsg(r))
  }
  return cards
})

/** New in notes: a card per run that changed notes I haven't seen since (server/notes-new.server.ts). */
export const getNotesNews = createServerFn({ method: 'GET' }).handler(async (): Promise<NewRun[]> => newRuns())

// ── Reactions and reminders (from the message menu) ─────────────────────────────────────────

/** My reaction on a message: added (on), taken away, or toggled (on left out). */
export const setReaction = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; emoji: string; on?: boolean }) => ({
    messageId: Number(d.messageId),
    emoji: String(d.emoji),
    on: d.on === undefined ? undefined : Boolean(d.on),
  }))
  .handler(async ({ data }) => {
    const r = setReactionRow(data.messageId, data.emoji, data.on)
    notify(r.channelId)
    return { on: r.on }
  })

/** A link's card, taken off a message with its ✕ (or put back, Undo). */
export const hidePreview = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; url: string; hidden: boolean }) => ({
    messageId: Number(d.messageId),
    url: String(d.url),
    hidden: Boolean(d.hidden),
  }))
  .handler(async ({ data }) => setPreviewHidden(data.messageId, data.url, data.hidden))

/** "Remind me": the post comes back at dueAt (ms), or never (null). */
export const setReminder = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; dueAt: number | null }) => ({
    messageId: Number(d.messageId),
    dueAt: d.dueAt === null ? null : Number(d.dueAt),
  }))
  .handler(async ({ data }) => {
    setReminderRow(data.messageId, data.dueAt)
    return { ok: true }
  })

/** A channel's due reminders seen (Catch up's Mark read). */
/** A channel's due reminders seen: those `ids` (the posts the page showed), or all (an older page's). */
export const clearReminders = createServerFn({ method: 'POST' })
  .validator((d: string | { channelId: string; at?: number; ids?: number[] }) =>
    typeof d === 'string'
      ? { channelId: d, before: undefined, ids: undefined }
      : {
          channelId: String(d.channelId),
          before: lateCutoff(d.at),
          ids: Array.isArray(d.ids) ? d.ids.map(Number).filter(Number.isSafeInteger).slice(0, 500) : undefined,
        },
  )
  .handler(async ({ data }) => {
    if (clearDueReminders(data.channelId, data.before, data.ids)) notify(data.channelId)
    return { ok: true }
  })

export const getSettings = createServerFn({ method: 'GET' }).handler(async (): Promise<Settings> => {
  const rows = stmt('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  return cleanSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))
})

export const updateSettings = createServerFn({ method: 'POST' })
  .validator(checkUpdate)
  .handler(async ({ data }) => {
    const put = stmt(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    db.transaction(() => {
      for (const [k, v] of Object.entries(data)) put.run(k, v)
      if (data.name !== undefined || data.emoji !== undefined) renameMyPosts()
    })()
    return { ok: true }
  })

// ── Read later ───────────────────────────────────────────────────────────────────────────
// (To-do used to live here too, as saved messages; it's checkboxes in the notes now: functions/todos.ts.
// Old 'todo' rows stay in the table, unused.)

type SavedKind = 'todo' | 'read'

export type SavedItem = {
  id: number
  kind: SavedKind
  messageId: number | null // null once the message is gone; the to-do keeps its copy
  channel: { id: string; name: string; icon: string } | null // null: shared from another app
  html: string // todo: the saved message
  preview: string // todo: one line of it; read: the page's title, else the link's
  url: string | null // read
  article: string | null // read: the note holding its text, if there is one
  domain: string | null // read
  savedWhen: string
  done: boolean
  archived: boolean
  /** Its reminder: when, and whether it came due (the link came back on top). */
  remind: { at: number; fired: boolean } | null
  /** The page's picture, from its preview (server/link-previews.server.ts). */
  image: string | null
}

type SavedRow = {
  id: number
  kind: SavedKind
  message_id: number | null
  channel_id: string | null
  channel_name: string | null
  channel_icon: string | null
  body: string | null
  url: string | null
  title: string | null
  page_title: string | null
  created_at: number
  done_at: number | null
  archived_at: number | null
  remind_at: number | null
  reminded_at: number | null
  article: string | null
}

const messageById = (id: number) =>
  stmt('SELECT id, channel_id, body FROM messages WHERE id = ?').get(id) as
    | { id: number; channel_id: string; body: string }
    | undefined

/** Saves a link from a message to Read later (on: true) or takes it off. Only links that are in the message. */
export const setReadLater = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; url: string; on: boolean }) => ({
    messageId: Number(d.messageId),
    url: String(d.url),
    on: Boolean(d.on),
  }))
  .handler(async ({ data }) => {
    const m = messageById(data.messageId)
    if (!m) throw new Error('No such message')
    const link = links(m.body).find((l) => l.url === data.url)
    if (!link) throw new Error('That link is not in the message')
    if (!data.on) {
      const gone = stmt(`DELETE FROM saved WHERE kind = 'read' AND url = ? AND done_at IS NULL RETURNING created_at`).get(link.url) as
        | { created_at: number }
        | undefined
      if (gone) unnoteSaved(link.url, gone.created_at)
    } else {
      const waiting = isToRead(link.url)
      stmt(
        `INSERT INTO saved (kind, message_id, channel_id, url, title, created_at) VALUES ('read', ?, ?, ?, ?, ?)
         ON CONFLICT(url) WHERE kind = 'read' DO UPDATE SET
           message_id = excluded.message_id, channel_id = excluded.channel_id, title = excluded.title,
           created_at = CASE WHEN done_at IS NULL THEN created_at ELSE excluded.created_at END,
           done_at = NULL, archived_at = NULL`,
      ).run(m.id, m.channel_id, link.url, link.title, Date.now())
      // The page's own title, in the background: the list shows the guess until it comes.
      const titled = refreshTitle(link.url).catch(() => {})
      const fetched = titled.then(() => saveArticle(link.url))
      if (!waiting) void noteSaved(link.url, fetched)
    }
    notify(m.channel_id)
    return { ok: true }
  })

/** A link shared from another app (routes/share.tsx) on Read later. */
export const saveSharedLink = createServerFn({ method: 'POST' })
  .validator((d: { url: string; title: string }) => ({ url: String(d.url), title: String(d.title).trim() }))
  .handler(async ({ data }) => ({ id: saveLink(data.url, data.title) }))

/** Ticks a to-do off or marks a link read (done: true), or puts it back (done: false). */
export const setSavedDone = createServerFn({ method: 'POST' })
  .validator((d: { id: number; done: boolean }) => ({ id: Number(d.id), done: Boolean(d.done) }))
  .handler(async ({ data }) => {
    const row = stmt('SELECT channel_id FROM saved WHERE id = ?').get(data.id) as { channel_id: string | null } | undefined
    if (!row) throw new Error('No such item')
    // Read: its reminder is done with too (one still coming is dropped); off the archive either way.
    stmt(
      `UPDATE saved SET done_at = ?, archived_at = NULL,
         remind_at = CASE WHEN ? THEN NULL ELSE remind_at END, reminded_at = CASE WHEN ? THEN NULL ELSE reminded_at END
       WHERE id = ?`,
    ).run(data.done ? Date.now() : null, data.done ? 1 : 0, data.done ? 1 : 0, data.id)
    notify(row.channel_id ?? 'sidebar')
    return { ok: true }
  })

/** Read later is on screen: its reminders' notifications are read. A POST the page sends once it
 *  shows, not part of loading it: a link from another site opening /later doesn't count. */
export const readLaterSeen = createServerFn({ method: 'POST' }).handler(async () => {
  readLaterNotifications()
  return { ok: true }
})

/**
 * Read later: everything to read (one whose reminder came due on top, then newest first), the
 * archived (most recently put away first) and the 50 most recently read.
 */
export const getSaved = createServerFn({ method: 'GET' })
  .validator((_kind: 'read') => 'read' as const)
  .handler(async ({ data: kind }) => {
    const select = `SELECT s.*, c.name AS channel_name, c.icon AS channel_icon
                    FROM saved s LEFT JOIN channels c ON c.id = s.channel_id WHERE s.kind = ?`
    const open = stmt(
      `${select} AND s.done_at IS NULL AND s.archived_at IS NULL
       ORDER BY COALESCE(s.reminded_at, s.created_at) DESC, s.id DESC`,
    ).all(kind) as SavedRow[]
    const archived = stmt(`${select} AND s.done_at IS NULL AND s.archived_at IS NOT NULL ORDER BY s.archived_at DESC LIMIT 100`).all(kind) as SavedRow[]
    const done = stmt(`${select} AND s.done_at IS NOT NULL ORDER BY s.done_at DESC LIMIT 50`).all(kind) as SavedRow[]
    const toItem = (r: SavedRow): SavedItem => ({
      id: r.id,
      kind: r.kind,
      messageId: r.message_id,
      channel: r.channel_id ? { id: r.channel_id, name: r.channel_name!, icon: r.channel_icon! } : null,
      html: r.body ? renderMarkdown(r.body) : '',
      preview: r.kind === 'todo' ? preview(r.body ?? '') : (r.page_title ?? r.title ?? ''),
      url: r.url,
      article: articleOf(r.article),
      domain: r.url ? shortUrl(r.url).split('/')[0] : null,
      savedWhen: shortWhen(r.created_at),
      done: r.done_at !== null,
      archived: r.archived_at !== null,
      remind: r.remind_at === null ? null : { at: r.remind_at, fired: r.reminded_at !== null },
      image: r.url ? (previewOfUrl(r.url, r.message_id ?? 0)?.image ?? null) : null,
    })
    return { open: open.map(toItem), archived: archived.map(toItem), done: done.map(toItem) }
  })

/** Fetches a saved link's text into the notes (one saved before that was done, or whose fetch failed). */
export const keepSavedText = createServerFn({ method: 'POST' })
  .validator((d: { id: number }) => ({ id: Number(d.id) }))
  .handler(async ({ data }) => {
    const url = stmt("SELECT url FROM saved WHERE id = ? AND kind = 'read'", true).get(data.id) as string | undefined
    if (!url) throw new Error('No such link')
    return { article: await saveArticle(url) }
  })

/** Archives a saved link (on) or puts it back to read. */
export const setSavedArchived = createServerFn({ method: 'POST' })
  .validator((d: { id: number; on: boolean }) => ({ id: Number(d.id), on: Boolean(d.on) }))
  .handler(async ({ data }) => {
    setArchived(data.id, data.on)
    return { ok: true }
  })

/** A saved link's reminder: at that time (ms) it comes back on top, with a push; null clears it. */
export const setSavedReminder = createServerFn({ method: 'POST' })
  .validator((d: { id: number; at: number | null }) => ({ id: Number(d.id), at: d.at === null ? null : Number(d.at) }))
  .handler(async ({ data }) => {
    setSavedReminderRow(data.id, data.at)
    return { ok: true }
  })
