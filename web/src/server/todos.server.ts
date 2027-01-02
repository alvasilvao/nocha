// To-dos are checkboxes in the notes: `- [ ] call the bank` anywhere in ~/notes is an open to-do,
// `- [x]` a done one, `- [/]` one in progress (open too), `- [-]` a cancelled one (off the list, as done). The files are the truth, as for all notes; this reads them through the
// notes index and writes them back with the same safe saves (only over the version read). New
// to-dos from Nocha (typed on the To-do page, the calendar, voice, a message) go at the end of
// today's daily note, as if typed on a new last line: no section of their own, like the ones typed
// in the note. One dated (📅) for a later day goes in that day's note instead, so it's there when
// that day comes. Server only.
import { isTemplate, templatesPlace } from './templates-folder.server'
import { Marked } from 'marked'
import { stmt } from '#/server/db.server'
import { Conflict, bodyOf, hashOf, notesVersion, readNoteFile, refresh, saveNote } from '#/server/notes.server'
import { splitFrontmatter } from '#/lib/tags'
import { ensureDaily, parseDaily } from '#/server/periodic.server'
import { hashtag, placeLink, wikilink } from '#/server/markdown.server'
import { wroteIn } from '#/server/written.server'
import { escapeHtml } from '#/lib/html'
import { blockIdOf, stripBlockId } from '#/lib/blocks'
import { ymd } from '#/lib/dates'
import { goesToPage } from '#/lib/nocha-links'
import { isClosed, markDoneOn, markOf, nextTodo, parseTodo, statusOf, withStatus, type TodoFields, type TodoStatus } from '#/lib/todo-fields'

/** `- [ ] text` / `* [x] text` / `1. [ ] text`, indented or not. */
const CHECKBOX = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX/-])(\]\s+)(.*\S)\s*$/

export type TodoLine = {
  noteId: string
  line: number // 0-based line in the file
  raw: string // the line as it is in the file: a tick only lands if it's still there
  text: string // after the checkbox
  done: boolean // or cancelled
  day: Date | null // the note's day, for daily notes
  mtime: number
}

// __byNote: each note's checkboxes and the hash they were read at, so a change reads that note
// alone (the index keeps no text: notes.server.ts bodyOf).
const cached = globalThis as unknown as {
  __todos?: { version: number; todos: TodoLine[] }
  __byNote?: Map<string, { hash: string; mtime: number; todos: TodoLine[] }>
}

/**
 * Every checkbox in the notes, in file order. Lines in code blocks and frontmatter don't count.
 * Worked out again only when the notes changed (notesVersion), and then only for the notes whose
 * hash moved; a new array each time, the same lines.
 */
export function allTodos(): TodoLine[] {
  const notes = refresh()
  const version = notesVersion()
  if (cached.__todos?.version !== version) {
    const byNote = (cached.__byNote ??= new Map())
    const todos: TodoLine[] = []
    const templates = templatesPlace()
    for (const e of notes.values()) {
      // For the notes made from it, not to do itself.
      if (isTemplate(e.id, templates)) continue
      let c = byNote.get(e.id)
      if (!c || c.hash !== e.hash || c.mtime !== e.mtime) {
        c = { hash: e.hash, mtime: e.mtime, todos: scanTodos([{ id: e.id, body: bodyOf(e), mtime: e.mtime }]).map(ownLine) }
        byNote.set(e.id, c)
      }
      todos.push(...c.todos)
    }
    for (const id of byNote.keys()) if (!notes.has(id)) byNote.delete(id)
    cached.__todos = { version, todos }
  }
  return [...cached.__todos.todos]
}

/**
 * A to-do's fields (parseTodo), worked out once per line: allTodos keeps a note's lines until the
 * note changes, so the badge, the Calendar and the alerts every 30 s don't parse every to-do again.
 * Shared: never changed by whoever reads them.
 */
const parsed = new WeakMap<TodoLine, TodoFields>()
export function fieldsOf(t: TodoLine): TodoFields {
  let f = parsed.get(t)
  if (!f) parsed.set(t, (f = parseTodo(t.text)))
  return f
}

/** The day of the daily note it's in; undefined in any other note. */
export const noteDayOf = (t: TodoLine) => (t.day ? ymd(t.day) : undefined)

/** The day it's for: its 📅 day, else its daily note's. Null for one without a date in any other note. */
export const dueDayOf = (t: TodoLine) => fieldsOf(t).day ?? noteDayOf(t) ?? null

// Copies of the line's strings: pieces cut from the note's text keep all of it in memory.
const own = (s: string) => (s.length < 13 ? s : Buffer.from(s, 'utf8').toString('utf8'))
const ownLine = (t: TodoLine): TodoLine => ({ ...t, raw: own(t.raw), text: own(t.text) })

/** The checkboxes in these notes. The jobs' scripts read them the same way (lib/checkboxes.py; tests/same-rules.json). */
export function scanTodos(notes: Iterable<{ id: string; body: string; mtime: number }>): TodoLine[] {
  const out: TodoLine[] = []
  for (const e of notes) {
    if (!e.body.includes('[')) continue
    const { frontmatter } = splitFrontmatter(e.body)
    const lines = e.body.split('\n')
    // Frontmatter lines are skipped by starting after them.
    let i = frontmatter === null ? 0 : frontmatter.split('\n').length + 2
    let fence = false
    for (; i < lines.length; i++) {
      if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence
      if (fence) continue
      const m = CHECKBOX.exec(lines[i])
      if (m)
        out.push({
          noteId: e.id,
          line: i,
          raw: lines[i],
          text: m[4],
          done: isClosed(statusOf(m[2])),
          day: parseDaily(e.id),
          mtime: e.mtime,
        })
    }
  }
  return out
}

/**
 * Saves a change to one note, read fresh from its file. `edit` gets the current text and returns
 * the new one (or null for no change). Tried again if an autosave lands in between.
 */
function editNote(id: string, edit: (body: string) => string | null) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = readNoteFile(id)
    if (current === null) throw new Conflict('That note is gone')
    const next = edit(current)
    if (next === null || next === current) return false
    try {
      saveNote(id, next, hashOf(current))
      return true
    } catch (e) {
      if (!(e instanceof Conflict)) throw e
    }
  }
  throw new Conflict('The note kept changing; try again')
}

/** Where a to-do line is now: at `line` if unchanged there, else wherever that exact line moved. */
function findLine(lines: string[], line: number, raw: string) {
  if (lines[line] === raw) return line
  const at = lines.indexOf(raw)
  if (at < 0) throw new Conflict('That to-do changed in its note; reload to see it')
  return at
}

/**
 * Rewrites the to-do at `line` in its note: `make` gets its checkbox match (head, mark, tail, text)
 * and returns the new line. Returns the line as written.
 */
function editTodo(noteId: string, line: number, raw: string, make: (m: RegExpExecArray) => string) {
  let written = raw
  editNote(noteId, (body) => {
    const lines = body.split('\n')
    const at = findLine(lines, line, raw)
    const m = CHECKBOX.exec(lines[at])
    if (!m) throw new Conflict('That line is no longer a to-do')
    lines[at] = written = make(m)
    return lines.join('\n')
  })
  return { raw: written }
}

/**
 * Ticks a to-do (done: true, with ✅ today's date) or unticks it (the date off), in its note. A
 * repeating one (🔁) gets its next above it when ticked; unticking takes that back, if untouched.
 * `at`: when it was ticked (a tick sent late from the outbox is done on that day, not today).
 */
export function setTodoDone(noteId: string, line: number, raw: string, done: boolean, at = Date.now()) {
  const on = done ? ymd(new Date(at)) : null
  let written = raw
  let now = line
  editNote(noteId, (body) => {
    const lines = body.split('\n')
    const i = (now = findLine(lines, line, raw))
    const m = CHECKBOX.exec(lines[i])
    if (!m) throw new Conflict('That line is no longer a to-do')
    const was = isClosed(statusOf(m[2]))
    lines[i] = written = `${m[1]}${done ? 'x' : ' '}${m[3]}${markDoneOn(m[4], on)}`
    // The day it was ticked: what its next one was counted from.
    const day = done ? on : parseTodo(m[4]).doneOn
    const next = day && was !== done ? nextTodo(m[4], day) : null
    const added = next === null ? null : `${m[1]} ${m[3]}${next}${raw.endsWith('\r') ? '\r' : ''}`
    if (added !== null && done) {
      lines.splice(i, 0, added)
      now = i + 1
    } else if (added !== null && lines[i - 1] === added) {
      lines.splice(i - 1, 1)
      now = i - 1
    }
    return lines.join('\n')
  })
  return { raw: written, line: now }
}

/** Changes a to-do's text (after its checkbox) in its note, as `change` makes it, and its `status` if given. Returns the line as written. */
export function rewriteTodo(noteId: string, line: number, raw: string, change: (text: string) => string, status?: TodoStatus) {
  const edited = editTodo(noteId, line, raw, (m) => {
    const was = statusOf(m[2])
    const next = withStatus(change(m[4]), was, status ?? was, ymd(new Date()))
    // Its block id stays: quotes and links find the line by it (the editor doesn't show it).
    const block = blockIdOf(m[4])
    return `${m[1]}${status && status !== was ? markOf(status) : m[2]}${m[3]}${next}${block && !blockIdOf(next) ? ` ^${block}` : ''}`
  })
  wroteIn(noteId, raw, edited.raw)
  return edited
}

/**
 * Adds `- [ ] text` as the last line of today's note (made if needed), or of its 📅 day's note when
 * that's a later day. Returns where it went.
 */
export function addTodo(text: string, d = new Date()) {
  const raw = `- [ ] ${text.replace(/\s*\n\s*/g, ' ').trim()}`
  const due = parseTodo(raw.slice(6)).day
  const [y, m, day] = (due ?? '').split('-').map(Number)
  // 'YYYY-MM-DD' strings sort as days do.
  const id = ensureDaily(due && due > ymd(d) ? new Date(y, m - 1, day) : d)
  editNote(id, (body) => body + (!body || body.endsWith('\n') ? '' : '\n') + raw + '\n')
  return { noteId: id, raw }
}

/** addTodo with words I typed or said, which count as writing (Activity); not one made from a post. */
export function addMyTodo(text: string, d = new Date()) {
  const added = addTodo(text, d)
  wroteIn(added.noteId, '', added.raw, 0, d.getTime())
  return added
}

/** Takes one to-do's line out of its note: the one at `line`, not others that say the same. Returns where it was (Undo: restoreTodo). */
export function removeTodo(noteId: string, line: number, raw: string) {
  let at = line
  editNote(noteId, (body) => {
    const lines = body.split('\n')
    at = findLine(lines, line, raw)
    lines.splice(at, 1)
    return lines.join('\n')
  })
  return { line: at }
}

/** Puts a to-do's line that was taken out back where it was (at the end of a note that's shorter now). */
export function restoreTodo(noteId: string, line: number, raw: string) {
  // Of a note with Windows line breaks, its own is on the line still.
  if (/[\r\n]/.test(raw.replace(/\r$/, '')) || !CHECKBOX.test(raw)) throw new Error('That isn’t a to-do')
  editNote(noteId, (body) => {
    const lines = body.split('\n')
    // Past the end: before the note's last line break, not after it.
    const end = lines.at(-1) === '' ? lines.length - 1 : lines.length
    lines.splice(Math.min(line, end), 0, raw)
    return lines.join('\n')
  })
}

/** Takes lines out of a note, if they're still there as written. */
export function removeLines(noteId: string, raws: string[]) {
  return editNote(noteId, (body) => {
    const lines = body.split('\n')
    const keep = lines.filter((l) => !raws.includes(l))
    return keep.length === lines.length ? null : keep.join('\n')
  })
}

// ── To-dos that point at a Nocha message ───────────────────────────────────────────────────
// A to-do from a message ends in a link to it. A post that's a note (in a channel's folder) gets a
// [[link]] to the note, which works in Obsidian too: `- [ ] Arsenal 3–2 Chelsea ([[Jobs/Football/2026-12-14|~football]])`;
// any other message a link to Nocha: `- [ ] Arsenal 3–2 Chelsea ([~football](/messages/123))`.

// /m/123 is how it was written before.
const MESSAGE_LINK = /\]\(\/(?:messages|m)\/(\d+)\)/g
const NOTE_LINK = /\[\[([^\]|#\n]+\/[^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g

const messageOfNote = (noteId: string) =>
  stmt('SELECT id FROM messages WHERE note_id = ? COLLATE NOCASE', true).get(noteId.trim()) as number | undefined

/** The messages a to-do's text links to (current ids). */
function linkedMessages(text: string) {
  const ids: number[] = []
  for (const m of text.matchAll(MESSAGE_LINK)) ids.push(currentMessageId(Number(m[1])))
  if (text.includes('[['))
    for (const m of text.matchAll(NOTE_LINK)) {
      const id = messageOfNote(m[1])
      if (id) ids.push(id)
    }
  return ids
}

/** A message id as it is now: following moves from replaced versions (message_moves). */
export function currentMessageId(id: number) {
  const moved = stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(id) as number | undefined
  return moved ?? id
}

/** Message ids (current ones) that an open to-do links to. */
export function messagesWithOpenTodos(todos = allTodos()) {
  const ids = new Set<number>()
  for (const t of todos) if (!t.done) for (const id of linkedMessages(t.text)) ids.add(id)
  return ids
}

export const messageTodoLine = (text: string, channel: string, messageId: number, noteId?: string | null) =>
  `${text.replace(/\s+/g, ' ').trim()} (${noteId ? `[[${noteId}|${channel}]]` : `[${channel}](/messages/${messageId})`})`

/** Open to-dos linking to a message (any version of it). */
export function openTodosFor(messageId: number, todos = allTodos()) {
  return todos.filter((t) => !t.done && linkedMessages(t.text).includes(messageId))
}

// ── Showing a to-do ──────────────────────────────────────────────────────────────────────

// A to-do's text is my own markdown (or a job's from my note): links to Nocha pages open as a
// post's do (lib/nocha-links.ts), web links in a new tab, raw HTML is shown as text.
const inline = new Marked({
  gfm: true,
  extensions: [wikilink, hashtag, placeLink],
  renderer: {
    html({ text }) {
      return escapeHtml(text)
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens)
      // A path on Nocha; not //host or /\host, which browsers read as another site.
      if (/^\/(?![/\\])/.test(href)) return `<a href="${escapeHtml(href)}"${goesToPage(href) ? ' class="page-link"' : ''} data-internal>${text}</a>`
      if (/^(https?:|mailto:)/i.test(href)) return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
      return text
    },
    image({ text }) {
      return escapeHtml(text)
    },
  },
})

/**
 * A to-do's text as HTML. Its [[links]] are the ones of a post (a.wikilink), so they open by the same
 * rule: beside the page on a computer (hooks/use-open-note.ts). A picture is a link too, not shown.
 */
export function todoHtml(text: string) {
  // A block id (lib/blocks.ts) isn't shown.
  // Longer than any to-do: as it's written, as drawing it could take minutes.
  if (text.length > 5000) return escapeHtml(text)
  return inline.parseInline(stripBlockId(text).replace(/!(?=\[\[)/g, ''), { async: false }) as string
}
