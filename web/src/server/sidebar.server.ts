// The side panel, with its counts (functions/sidebar.ts). Server only.
import { projectLinks } from './projects.server'
import { signedInHere } from './access.server'
import { dmOf } from './channels.server'
import type { ChannelSummary } from './channels.server'
import { stmt } from './db.server'
import { draftCount } from './drafts.server'
import { syncFeeds } from './feeds.server'
import { gettingStarted } from './getting-started.server'
import { fillHues } from './hues.server'
import { savedUrls, toReadSummary } from './later.server'
import { preview } from './markdown.server'
import { drainOutbox } from './messages.server'
import { anyNotesNews, newRunCount } from './notes-new.server'
import { anyNotification, unreadNotifications } from './notifications.server'
import { dailyNaming, folders, voiceSettings, replyCommand } from './paths.server'
import { noteReminders } from './reminders.server'
import { panelSections, sections } from './sections.server'
import { setupSteps } from './setup.server'
import { CHANNEL_ORDER, stars } from './stars.server'
import { UNREAD_REPLY, unreadThreadCount } from './threads.server'
import { allTodos, dueDayOf } from './todos.server'
import { updateRow } from './update.server'
import { voiceProvider } from './voice-providers.server'
import { UNREAD_POST } from './unread.server'
import { shortWhen, ymd } from '#/lib/dates'
import { DM_PREFIX } from '#/lib/dm'

/** New answers in threads over unmuted channels. */
const unreadAnswers = () =>
  stmt(`SELECT COUNT(*) FROM messages t JOIN channels c ON c.id = t.channel_id WHERE c.muted = 0 AND ${UNREAD_REPLY}`, true)
    .get() as number

/** Whether any thread has a reply: the Threads row shows from then on. */
const anyThread = () =>
  !!stmt('SELECT 1 FROM messages WHERE thread_id IS NOT NULL AND hidden_at IS NULL LIMIT 1', true).get()

/** `request`: whose device it is (what's left to set up, whether it signed in). */
export function sidebar(request: Request) {
  drainOutbox()
  syncFeeds()
  fillHues()
  const rows = stmt(
      `SELECT c.id, c.name, c.icon, c.hue, c.muted, c.push, c.bot_label, c.bot_icon,
         (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND ${UNREAD_POST})
         AS unread,
         (SELECT MAX(created_at) FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL
            AND m.hidden_at IS NULL) AS lastAt,
         (SELECT body FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL AND m.hidden_at IS NULL
            ORDER BY id DESC LIMIT 1) AS lastBody
       FROM channels c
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
  const started = gettingStarted()
  const answers = new Map(
    stmt(`SELECT t.channel_id, COUNT(*) FROM messages t WHERE t.channel_id LIKE '${DM_PREFIX}%' AND ${UNREAD_REPLY} GROUP BY t.channel_id`)
      .raw()
      .all() as [string, number][],
  )
  const reminders = { unread: unreadNotifications(), any: anyNotification() }
  const channels: ChannelSummary[] = rows.map(({ lastBody, bot_label, bot_icon, ...c }) => ({
    ...c,
    ...(started?.id === c.id ? { gettingStarted: started.folder } : {}),
    dm: dmOf(c.id, bot_label, bot_icon),
    ...(answers.has(c.id) ? { answers: answers.get(c.id) } : {}),
    starred: starredChannels.has(c.id),
    muted: c.muted === 1,
    push: c.push === 1,
    lastWhen: c.lastAt ? shortWhen(c.lastAt) : '',
    lastPreview: lastBody ? preview(lastBody) : 'No messages yet',
  }))

  // To-dos are checkboxes in the notes (server/todos.server.ts); the saved table only holds Read later now.
  // The badge counts what's on your plate now: open ones due today or before (without a 📅, on
  // their daily note's day), and ones with no day at all.
  const today = ymd(new Date())
  const openTodos = allTodos().filter((t) => {
    if (t.done) return false
    const day = dueDayOf(t)
    return day === null || day <= today // 'YYYY-MM-DD' strings sort as days do
  })
  const read = toReadSummary()

  return {
    channels,
    // The daily notes' folder and how they're named (nocha.toml's [folders], or Obsidian's): the page knows them by it (lib/daily-name.ts).
    dailyFolder: folders().daily,
    dailyNaming: dailyNaming(),
    // The words that make what's jotted down a to-do (nocha.toml's [voice]; lib/task-cue.ts).
    taskWords: voiceSettings().taskWords,
    // Whether something answers replies and runs jobs (nocha.toml's `reply`): Schedule shows only then.
    runner: replyCommand() !== null,
    // Whether voice works (a provider set up and chosen, Settings → Voice): the mic shows only then.
    voice: !!voiceProvider(),
    // Starred, in order: channels by id, folders and notes by path (the panel leaves out any gone since).
    stars: starred,
    // My own sections, in order, with what's in each (as stars: by id or path).
    sections: sections(),
    projects: projectLinks(),
    // Their order, with Starred, Channels and DM agents among them (ids: lib/section-order.ts).
    sectionOrder: panelSections(),
    // Notes' reminders, by note: their menus show the time.
    noteReminders: noteReminders(),
    // The app badge and Home's count: new posts, thread answers and reminders (as push.server's unreadTotal).
    totalUnread: channels.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) + unreadAnswers() + reminders.unread,
    // Runs (a job's, Claude's, a stretch outside Nocha) that changed notes I haven't seen: New in notes' count.
    newNotes: newRunCount(),
    // Whether it ever had any: its row stays, for what was seen earlier.
    anyNotesNews: anyNotesNews(),
    // Threads with new answers: the Threads & DMs row's count (a thread answer isn't channel unread).
    threads: { unread: unreadThreadCount(), any: anyThread() },
    // Replies typed and not sent: the Drafts row.
    drafts: draftCount(),
    todo: { open: openTodos.length, latest: openTodos.at(-1)?.text ?? null },
    readLater: { open: read.n, latest: read.latest, urls: savedUrls() },
    // What's left to set up, and what's done: Finish setting up, on top of the list.
    setup: setupSteps(request),
    // A new version of Nocha to install, or one going in: a row on top of the list.
    update: updateRow(),
    // This device signed in with a passkey: your menu has Sign out.
    signedIn: signedInHere(request),
    // What came due (to-do alerts, reminders) and isn't read: the Reminders row's count.
    reminders,
  }
}
