// A to-do's details in its line (lib/todo-fields.ts), and which timed to-dos notify when
// (server/todo-alerts.server.ts).
import { describe, expect, it } from 'vitest'
import { fieldRanges, formatTodo, markDoneOn, parseTodo, whenLabel } from '#/lib/todo-fields'
import { alertBody, dueAlerts, plainText } from '#/server/todo-alerts.server'
import type { TodoLine } from '#/server/todos.server'

describe('parseTodo', () => {
  it('reads the details after the words', () => {
    expect(parseTodo('call the dentist 📅 2026-12-20 14:00-15:00 🔔 30m ✅ 2026-12-19')).toEqual({
      text: 'call the dentist',
      day: '2026-12-20',
      start: 840,
      end: 900,
      remind: 30,
      doneOn: '2026-12-19',
    })
    expect(parseTodo('pay rent 📅 2026-12-20')).toMatchObject({ text: 'pay rent', day: '2026-12-20', start: null, end: null, remind: null })
    expect(parseTodo('yoga 📅 2026-12-20 9:05 🔔 1h').remind).toBe(60)
    expect(parseTodo('yoga 📅 2026-12-20 9:05 🔔 0m').remind).toBe(0)
    expect(parseTodo('yoga 📅 2026-12-20 9:05 🔕').remind).toBe('off')
    expect(parseTodo('just words')).toMatchObject({ text: 'just words', day: null, start: null })
  })

  it('still reads a time before the words (the old order)', () => {
    expect(parseTodo('14:00-15:30 call the plumber 📅 2026-12-18')).toMatchObject({ text: 'call the plumber', start: 840, end: 930 })
    // Without a date, a time at the start is just words.
    expect(parseTodo('07:30 run')).toMatchObject({ text: '07:30 run', start: null })
  })

  it('leaves a time that makes no sense in the words', () => {
    expect(parseTodo('x 📅 2026-12-18 15:00-14:00')).toMatchObject({ text: 'x 15:00-14:00', day: '2026-12-18', start: null })
    expect(parseTodo('x 📅 2026-12-18 25:00')).toMatchObject({ text: 'x 25:00', start: null })
  })

  it('writes back what it read, in the new order', () => {
    const line = '14:00-15:00 call the dentist 🔔 30m 📅 2026-12-20 ✅ 2026-12-19'
    // The order from before.
    expect(formatTodo(parseTodo('call the dentist 📅 2026-12-20 14:00-15:00 🔔 30m ✅ 2026-12-19'))).toBe(line)
    expect(formatTodo(parseTodo(line))).toBe(line)
    expect(formatTodo(parseTodo('14:00 call 📅 2026-12-20'))).toBe('14:00 call 📅 2026-12-20')
    expect(formatTodo({ ...parseTodo('a 📅 2026-12-20 14:00 🔔 2h'), start: null })).toBe('a 📅 2026-12-20') // all day: no 🔔
    expect(formatTodo({ ...parseTodo('a 📅 2026-12-20'), day: null })).toBe('a')
  })

  it('marks when it was done', () => {
    expect(markDoneOn('call', '2026-12-16')).toBe('call ✅ 2026-12-16')
    expect(markDoneOn('call ✅ 2026-12-15', '2026-12-16')).toBe('call ✅ 2026-12-15')
    expect(markDoneOn('call ✅ 2026-12-15 #x', null)).toBe('call #x')
  })

  it('finds the details to draw as chips', () => {
    const t = 'call 📅 2026-12-20 14:00 🔔 30m'
    expect(fieldRanges(t).map((r) => [t.slice(r.from, r.to), r.kind])).toEqual([
      ['📅 2026-12-20 14:00', 'when'],
      ['🔔 30m', 'remind'],
    ])
  })

  it('labels a day and time', () => {
    expect(whenLabel({ day: '2026-12-16', start: 840, end: 900 }, '2026-12-16')).toBe('Today 14:00–15:00')
    expect(whenLabel({ day: '2026-12-17', start: null, end: null }, '2026-12-16')).toBe('Tomorrow')
    expect(whenLabel({ day: '2026-12-19', start: null, end: null }, '2026-12-16')).toBe('Sat')
    expect(whenLabel({ day: '2027-01-02', start: 600, end: null }, '2026-12-16')).toBe('Sat 2 Jan 2027 10:00')
  })
})

const todo = (text: string, done = false): TodoLine => ({ noteId: 'Daily/2026-12-16', line: 3, raw: `- [ ] ${text}`, text, done, day: null, mtime: 0 })
const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m).getTime()

describe('dueAlerts', () => {
  const todos = [
    todo('dentist 📅 2026-12-20 14:00-15:00'), // default lead
    todo('call mum 📅 2026-12-20 14:00 🔔 30m'),
    todo('no buzz 📅 2026-12-20 14:00 🔕'),
    todo('all day 📅 2026-12-20'),
    todo('done one 📅 2026-12-20 14:00', true),
  ]
  const words = (now: number, fallback: number | 'off' = 10) => dueAlerts(now, todos, fallback).map((a) => a.fields.text)

  it('comes at its lead time, by its own 🔔 or the default', () => {
    expect(words(at(13, 29))).toEqual([])
    expect(words(at(13, 30))).toEqual(['call mum'])
    expect(words(at(13, 50))).toEqual(['dentist']) // call mum's was 20 min ago: too late
    expect(words(at(13, 40))).toEqual(['call mum'])
    expect(words(at(13, 52), 'off')).toEqual([])
  })

  it('is dropped when more than 15 minutes late', () => {
    expect(words(at(14, 4))).toEqual(['dentist'])
    expect(words(at(14, 6))).toEqual([])
  })

  it('gets a new key when it moves', () => {
    const a = dueAlerts(at(13, 50), [todo('x 📅 2026-12-20 14:00')], 10)[0]
    const b = dueAlerts(at(14, 20), [todo('x 📅 2026-12-20 14:30')], 10)[0]
    expect(a.key).not.toBe(b.key)
    expect(alertBody(a, at(13, 50))).toBe('14:00 · in 10 min')
    expect(alertBody(b, at(14, 30))).toBe('14:30 · now')
  })

  it('reads links as their words', () => {
    expect(plainText('Arsenal **won** ([#football](/messages/12)) see [[Jobs/Football/x|#football]]')).toBe('Arsenal won (#football) see #football')
  })
})

describe('a to-do’s block id', () => {
  it('stays last when its details change or it’s ticked', async () => {
    const { parseTodo, formatTodo, markDoneOn } = await import('#/lib/todo-fields')
    const f = parseTodo('call the dentist 📅 2026-12-20 ^k3f9a')
    expect(f).toMatchObject({ text: 'call the dentist', day: '2026-12-20', block: 'k3f9a' })
    expect(formatTodo({ ...f, start: 840, end: null })).toBe('14:00 call the dentist 📅 2026-12-20 ^k3f9a')
    expect(markDoneOn('call ^k3f9a', '2026-12-19')).toBe('call ✅ 2026-12-19 ^k3f9a')
    expect(markDoneOn('call ✅ 2026-12-19 ^k3f9a', null)).toBe('call ^k3f9a')
  })
})

// How Obsidian Tasks reads a line: its own details off the end, one by one, until something it doesn't know.
const tasksReads = (line: string) => {
  const own = /\s*(?:(?:📅|⏳|🛫|➕|✅|❌) *\d{4}-\d{2}-\d{2}|🔁 ?[a-zA-Z0-9, !]+|[🔺⏫🔼🔽⏬]|(?:🆔|⛔) *[\w,-]+|🏁 *\w+|(?:^|\s)#\S+)$/u
  let rest = line.replace(/ \^[\w-]+$/, '')
  const found: string[] = []
  for (let m = own.exec(rest); m; m = own.exec(rest)) {
    found.unshift(m[0].trim())
    rest = rest.slice(0, m.index)
  }
  return found
}

describe('a to-do as Obsidian Tasks reads it', () => {
  it('has every detail Tasks knows, with a time and a notification too', () => {
    const all = formatTodo(parseTodo('pay ⏫ ⏳ 2026-12-19 📅 2026-12-20 14:00-15:00 🔔 30m 🔁 every week ^ab1'))
    expect(all).toBe('14:00-15:00 pay 🔔 30m ⏫ ⏳ 2026-12-19 🔁 every week 📅 2026-12-20 ^ab1')
    expect(tasksReads(all)).toEqual(['⏫', '⏳ 2026-12-19', '🔁 every week', '📅 2026-12-20'])
    // Written again, it stays as it is.
    expect(formatTodo(parseTodo(all))).toBe(all)
    // Why: in the order from before it had none.
    expect(tasksReads('pay 📅 2026-12-20 14:00-15:00 🔔 30m')).toEqual([])
  })
})
