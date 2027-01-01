// Settings → Stats: what this Nocha holds, and the disk space it takes. Counted when the section is
// opened; nothing is kept. Server only.
import fs from 'node:fs/promises'
import path from 'node:path'
import { stmt } from '#/server/db.server'
import { NOTES_DIR, allTags, folders, refresh } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'
import { allTodos } from '#/server/todos.server'

export type Space = { files: number; bytes: number }
export type Stats = Awaited<ReturnType<typeof countAll>>

/** The parts of the data folder worth a name, by path. What's in none of them is "Everything else". */
const PARTS: { name: string; hint: string; is: (rel: string) => boolean }[] = [
  { name: 'Database', hint: 'Posts, replies, settings', is: (p) => /^state\/nocha\.db(-wal|-shm)?$/.test(p) },
  { name: 'Search index', hint: 'Your notes’ text, for search', is: (p) => /^state\/notes-search\.db(-wal|-shm)?$/.test(p) },
  { name: 'Last seen', hint: 'Notes as you last saw them, to show what’s new', is: (p) => /^state\/notes-seen\.db(-wal|-shm)?$/.test(p) },
  // claude-projects: from before Pi, still on disk.
  { name: 'Conversations', hint: 'What lets a thread carry on', is: (p) => p.startsWith('state/pi-sessions/') || p.startsWith('state/claude-projects/') },
  { name: 'Run logs', hint: 'What each job did', is: (p) => p.startsWith('logs/') || p.startsWith('state/runs/') },
  { name: 'Notes’ history', hint: 'Earlier versions of your notes', is: (p) => p.startsWith('history/') },
  { name: 'Backups', hint: 'Copies of the database', is: (p) => p.startsWith('backup/') || p === 'state/nocha.db.before-update' || p === 'state/nocha.db.updating' },
]

/** Calls `each` for every file under `dir`, with its path from there. Links aren't followed; what goes or can't be read meanwhile is skipped. */
async function walk(dir: string, each: (rel: string, bytes: number) => void, skip = '', rel = ''): Promise<void> {
  const items = await fs.readdir(path.join(dir, rel), { withFileTypes: true }).catch(() => [])
  for (const d of items) {
    const at = rel ? `${rel}/${d.name}` : d.name
    if (d.isDirectory()) {
      if (path.join(dir, at) !== skip) await walk(dir, each, skip, at)
    } else if (d.isFile()) {
      const s = await fs.lstat(path.join(dir, at)).catch(() => null)
      if (s) each(at, s.size)
    }
  }
}

const none = (): Space => ({ files: 0, bytes: 0 })
const add = (to: Space, bytes: number) => {
  to.files++
  to.bytes += bytes
}

async function notesSpace() {
  const attachments = none()
  const trash = none()
  const hidden = none()
  await walk(NOTES_DIR, (rel, bytes) => {
    if (rel.startsWith('.trash/')) add(trash, bytes)
    else if (rel.split('/').some((s) => s.startsWith('.'))) add(hidden, bytes)
    else if (!rel.endsWith('.md')) add(attachments, bytes)
  }, ROOT)
  return { attachments, trash, hidden }
}

async function dataSpace() {
  const parts = PARTS.map(({ name, hint }) => ({ name, hint, ...none() }))
  const rest = { name: 'Everything else', hint: 'Jobs, agents, calendars', ...none() }
  await walk(ROOT, (rel, bytes) => {
    const i = PARTS.findIndex((p) => p.is(rel))
    add(i < 0 ? rest : parts[i], bytes)
  }, NOTES_DIR)
  return [...parts.sort((a, b) => b.bytes - a.bytes), rest].filter((p) => p.files > 0)
}

const count = (sql: string) => stmt(sql, true).get() as number

async function countAll() {
  const notes = [...refresh().values()]
  const todos = allTodos()
  const [space, data] = await Promise.all([notesSpace(), dataSpace()])
  return {
    notes: {
      count: notes.length,
      bytes: notes.reduce((n, e) => n + e.size, 0),
      folders: folders().length,
      tags: allTags().length,
      todos: { open: todos.filter((t) => !t.done).length, done: todos.filter((t) => t.done).length },
      ...space,
    },
    posts: {
      posts: count('SELECT count(*) FROM messages WHERE thread_id IS NULL AND hidden_at IS NULL'),
      replies: count('SELECT count(*) FROM messages WHERE thread_id IS NOT NULL AND hidden_at IS NULL'),
      channels: count('SELECT count(*) FROM channels'),
    },
    data,
  }
}

let counting: Promise<Stats> | undefined
/** Everything, counted now. Asked again while counting (two devices): the same count. */
export const stats = (): Promise<Stats> => (counting ??= countAll().finally(() => (counting = undefined)))
