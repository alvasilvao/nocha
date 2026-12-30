// Notifications for timed to-dos: `- [ ] call the dentist 📅 2026-12-20 14:00-15:00` buzzes the
// phone before 14:00, by the to-do's own 🔔 (`🔔 30m`, `🔔 0m` at its start, `🔕` none) or else the
// lead time in Settings (todoRemind). All-day to-dos and ticked ones never notify. Each goes once
// (todo_alerts); one more than LATE_MS overdue (Nocha was down, the note came late) is skipped
// rather than sent late. Checked with the reminders (plugins/background.ts). Server only.
import { createHash } from 'node:crypto'
import { stmt } from './db.server'
import { readSettledTodoAlerts, recordNotification, todoUrl } from './notifications.server'
import { pushTodo } from './push.server'
import { readSettings } from './settings.server'
import { allTodos, fieldsOf } from './todos.server'
import { withoutHighlights } from '#/lib/marks'
import { plainLinks } from '#/lib/note-links'
import { todoRemindOf } from '#/lib/settings'
import { hhmm } from '#/lib/todo-fields'
import type { TodoFields } from '#/lib/todo-fields'

/** A notification this late is dropped, not sent. */
const LATE_MS = 15 * 60_000
/** Sent ones are forgotten after this long. */
const KEEP_MS = 30 * 86_400_000

export type DueAlert = { key: string; fields: TodoFields; noteId: string; line: number; at: number; startsAt: number; lead: number }

/** Words for a push: markdown links and [[links]] as their text. */
export function plainText(md: string) {
  return withoutHighlights(plainLinks(md))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The open timed to-dos whose notification time has come (and isn't LATE_MS past), at `now`. */
export function dueAlerts(now: number, todos = allTodos(), fallback = todoRemindOf(readSettings())): DueAlert[] {
  const out: DueAlert[] = []
  for (const t of todos) {
    if (t.done) continue
    const f = fieldsOf(t)
    if (!f.day || f.start === null) continue
    const lead = f.remind ?? fallback
    if (lead === 'off') continue
    const [y, m, d] = f.day.split('-').map(Number)
    const startsAt = new Date(y, m - 1, d, 0, f.start).getTime()
    const at = startsAt - lead * 60_000
    if (at > now || now - at > LATE_MS) continue
    const key = createHash('sha256').update(`${f.day} ${f.start} ${lead} ${f.text}`).digest('base64url').slice(0, 22)
    out.push({ key, fields: f, noteId: t.noteId, line: t.line, at, startsAt, lead })
  }
  return out
}

/** "14:00–15:00 · in 10 min", "14:00 · now". */
export function alertBody(a: Pick<DueAlert, 'fields' | 'startsAt'>, now: number) {
  const { start, end } = a.fields
  const time = `${hhmm(start!)}${end !== null ? `–${hhmm(end)}` : ''}`
  const mins = Math.round((a.startsAt - now) / 60_000)
  const when = mins <= 0 ? 'now' : mins >= 60 && mins % 60 === 0 ? `in ${mins / 60} h` : `in ${mins} min`
  return `${time} · ${when}`
}

/** Sends what's due, each once. Never throws. */
export async function fireTodoAlerts(now = Date.now()) {
  try {
    stmt('DELETE FROM todo_alerts WHERE sent_at < ?').run(now - KEEP_MS)
    const todos = allTodos()
    // The ones sent before whose to-do is done or moved since: nothing left to read.
    readSettledTodoAlerts(todos, now)
    for (const a of dueAlerts(now, todos)) {
      // Claimed before sending: two checks at once never both send it.
      if (stmt('INSERT OR IGNORE INTO todo_alerts (key, sent_at) VALUES (?, ?)').run(a.key, now).changes === 0) continue
      const note = {
        title: `⏰ ${plainText(a.fields.text)}`.slice(0, 120),
        body: alertBody(a, now),
        url: todoUrl(a.fields.day!, a.noteId, a.line),
      }
      // Kept for the Reminders page first: a failed push is still worth finding there.
      const nid = recordNotification(
        { kind: 'todo', ...note, ref: { noteId: a.noteId, line: a.line, words: a.fields.text, day: a.fields.day!, start: a.fields.start! } },
        now,
      )
      await pushTodo({ ...note, tag: `todo-${a.key}`, nid })
    }
  } catch (e) {
    console.error('to-do alerts:', e)
  }
}
