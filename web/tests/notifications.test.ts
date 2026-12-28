// The notifications page: what's kept when a to-do alert goes out, what became of the to-do since,
// and when each is read. The push service is never called (setSender).
import { beforeEach, describe, expect, it } from 'vitest'
import { vault } from './helpers'
import { db } from '#/server/db.server'
import {
  listNotifications,
  noteTarget,
  postTarget,
  readNotificationsAbout,
  readNotificationsAt,
  recordNotification,
  setNotificationsRead,
  unreadNotifications,
} from '#/server/notifications.server'
import { calendarTodo } from '#/server/calendar.server'
import { setSender } from '#/server/push.server'
import { fireTodoAlerts } from '#/server/todo-alerts.server'
import { sideTodo, todoSide } from '#/lib/todo-side'

setSender(async () => ({ statusCode: 201 }))

const at = (h: number, m: number) => new Date(2026, 11, 20, h, m).getTime()
const NOTE = 'Daily/2026-12-20'

beforeEach(() => {
  db.prepare('DELETE FROM notifications').run()
  db.prepare('DELETE FROM todo_alerts').run()
})

it('one whose address the app started at is read, and only that one', () => {
  const add = (url: string) => recordNotification({ kind: 'reminder', title: 'T', body: '', url })
  const url = '/calendar/day/2026-12-20?open=t%3ADaily%2F2026-12-20%3A2'
  add(url)
  const other = add('/calendar/day/2026-12-20?open=t%3ADaily%2F2026-12-20%3A3')
  expect(readNotificationsAt(url)).toBe(1)
  expect(listNotifications().filter((n) => !n.read).map((n) => n.id)).toEqual([other])
})

/** The to-do alert for "dentist" at 14:00, sent at 13:50 (the default 10 min lead). */
async function alertDentist() {
  vault({ [NOTE]: '# Today\n\n- [ ] dentist 📅 2026-12-20 14:00-15:00\n' })
  await fireTodoAlerts(at(13, 50))
}

describe('notifications page', () => {
  it('keeps a to-do alert, unread, opening the to-do on the calendar', async () => {
    await alertDentist()
    const [n] = listNotifications(at(13, 55))
    expect(n).toMatchObject({ kind: 'todo', title: '⏰ dentist', body: '14:00–15:00 · in 10 min', time: '13:50', read: false })
    expect(n.todo).toEqual({ state: 'open' })
    expect(n.url).toBe(`/calendar/day/2026-12-20?open=${encodeURIComponent(`t:${NOTE}:2`)}`)
    expect(sideTodo(n.side!)).toEqual({ noteId: NOTE, line: 2 })
    expect(calendarTodo(NOTE, 2)).toMatchObject({ day: '2026-12-20', title: 'dentist', done: false })
    expect(unreadNotifications(at(13, 55))).toBe(1)
  })

  it('a to-do beside the page: any note’s name, one without a date, none on another line', () => {
    expect(sideTodo(todoSide('Work/C# 100%: plan', 3))).toEqual({ noteId: 'Work/C# 100%: plan', line: 3 })
    expect(todoSide('C#', 3)).not.toContain('#')
    expect([sideTodo('tag:art'), sideTodo('todo:x:A'), sideTodo('todo:1:%')]).toEqual([null, null, null])
    vault({ A: 'text\n- [ ] someday\n' })
    expect(calendarTodo('A', 1)).toMatchObject({ day: '', time: null, title: 'someday' })
    expect(calendarTodo('A', 0)).toBeNull()
  })

  it('says when the to-do was ticked, moved or removed', async () => {
    await alertDentist()
    vault({ [NOTE]: '# Today\n\n- [x] dentist 📅 2026-12-20 14:00-15:00\n' })
    expect(listNotifications(at(14, 0))[0].todo).toEqual({ state: 'done' })

    // Moved, and a line further down: found by its words, the link follows it.
    vault({ [NOTE]: '# Today\n\nnew line\n- [ ] dentist 📅 2026-12-21 09:00\n' })
    const [moved] = listNotifications(at(14, 0))
    expect(moved.todo).toEqual({ state: 'moved', when: 'Tomorrow · 09:00' })
    expect(moved.url).toBe(`/calendar/day/2026-12-21?open=${encodeURIComponent(`t:${NOTE}:3`)}`)

    vault({ [NOTE]: '# Today\n' })
    const [gone] = listNotifications(at(14, 0))
    expect(gone.todo).toEqual({ state: 'gone' })
    expect(gone.url).toContain('/calendar/day/2026-12-20') // the alert's own link
  })

  it('is read one by one, or all at once, and forgotten after 30 days', () => {
    const a = recordNotification({ kind: 'reminder', title: 'Nocha', body: 'Test notification ✓', url: '/settings' }, at(10, 0))!
    recordNotification({ kind: 'reminder', title: 'Nocha', body: 'Test notification ✓', url: '/settings' }, at(10, 1))
    expect(unreadNotifications(at(11, 0))).toBe(2)
    // Opening the page alone reads nothing.
    listNotifications(at(11, 0))
    expect(unreadNotifications(at(11, 0))).toBe(2)
    setNotificationsRead([a], true, at(11, 0))
    expect(listNotifications(at(11, 0)).map((n) => n.read)).toEqual([false, true])
    setNotificationsRead([a], false)
    expect(unreadNotifications(at(11, 0))).toBe(2)
    setNotificationsRead('all')
    expect(unreadNotifications(at(11, 0))).toBe(0)
    expect(listNotifications(at(10, 0) + 31 * 86_400_000)).toEqual([])
  })

  it('is read once what it was about is: the post, the note', async () => {
    recordNotification({ kind: 'reminder', title: '⏰ Reminder', body: 'x', url: '/messages/7', target: postTarget(7) }, at(10, 0))
    await alertDentist()
    expect(unreadNotifications(at(13, 55))).toBe(2)
    readNotificationsAbout([postTarget(8)])
    expect(unreadNotifications(at(13, 55))).toBe(2)
    readNotificationsAbout([postTarget(7)])
    expect(unreadNotifications(at(13, 55))).toBe(1)
    readNotificationsAbout([noteTarget(NOTE)])
    expect(unreadNotifications(at(13, 55))).toBe(0)
  })

  it('reads a to-do alert once its to-do is done', async () => {
    await alertDentist()
    vault({ [NOTE]: '# Today\n\n- [x] dentist 📅 2026-12-20 14:00-15:00\n' })
    await fireTodoAlerts(at(14, 0))
    expect(unreadNotifications(at(14, 0))).toBe(0)
  })

  it('leaves a done to-do’s alert unread once I mark it so', async () => {
    await alertDentist()
    vault({ [NOTE]: '# Today\n\n- [x] dentist 📅 2026-12-20 14:00-15:00\n' })
    const [n] = listNotifications(at(14, 0))
    expect(n.read).toBe(true)
    setNotificationsRead([n.id], false)
    // Neither the page nor the alerts' timer reads it again.
    expect(listNotifications(at(14, 1))[0].read).toBe(false)
    await fireTodoAlerts(at(14, 2))
    expect(unreadNotifications(at(14, 2))).toBe(1)
    setNotificationsRead([n.id], true, at(14, 3))
    expect(listNotifications(at(14, 3))[0].read).toBe(true)
  })
})
