// Repeating to-dos (🔁): the next one (lib/todo-fields.ts), and ticking in the note (server/todos.server.ts).
import { describe, expect, it } from 'vitest'
import { formatTodo, nextTodo, parseTodo } from '#/lib/todo-fields'
import { readNoteFile } from '#/server/notes.server'
import { addTodo, setTodoDone } from '#/server/todos.server'

const next = (text: string, done = '2026-12-24') => nextTodo(text, done)

describe('nextTodo', () => {
  it('counts from the 📅 day, keeping the time and notification', () => {
    expect(next('water 🔁 every week 📅 2026-12-21 09:00 🔔 30m ^ab1')).toBe('water 🔁 every week 📅 2026-12-28 09:00 🔔 30m')
    expect(next('a 🔁 every 2 days 📅 2026-12-31')).toBe('a 🔁 every 2 days 📅 2027-01-02')
    expect(next('a 🔁 every month 📅 2027-01-31')).toBe('a 🔁 every month 📅 2027-02-28')
    expect(next('a 🔁 every year 📅 2028-02-29')).toBe('a 🔁 every year 📅 2029-02-28')
    // 2026-12-25 is a Friday.
    expect(next('a 🔁 every weekday 📅 2026-12-25')).toBe('a 🔁 every weekday 📅 2026-12-28')
    expect(next('a 🔁 every Monday 📅 2026-12-28')).toBe('a 🔁 every Monday 📅 2027-01-04')
  })

  it('counts from the day it was done, with "when done" or no day', () => {
    expect(next('a 🔁 every week when done 📅 2026-12-01')).toBe('a 🔁 every week when done 📅 2026-12-31')
    expect(next('a 🔁 every day')).toBe('a 🔁 every day 📅 2026-12-25')
  })

  it('leaves a rule it does not know, and keeps it as written', () => {
    expect(next('a 🔁 every week on Sunday 📅 2026-12-20')).toBeNull()
    expect(next('a 📅 2026-12-20')).toBeNull()
    const line = 'a 🔁 every week on Sunday 📅 2026-12-20'
    expect(formatTodo(parseTodo(line))).toBe(line)
  })
})

describe('ticking a repeating to-do', () => {
  it('adds the next above it, and unticking takes it back', () => {
    const { noteId, raw } = addTodo('bins 🔁 every week')
    const has = () => (readNoteFile(noteId) ?? '').split('\n').filter((l) => l.includes('bins'))
    const at = new Date('2026-12-24T12:00:00').getTime()
    const line = () => (readNoteFile(noteId) ?? '').split('\n').findIndex((l) => l.includes('bins'))
    const ticked = setTodoDone(noteId, line(), raw, true, at)
    expect(has()).toEqual(['- [ ] bins 🔁 every week 📅 2026-12-31', '- [x] bins 🔁 every week ✅ 2026-12-24'])
    // Ticked again (a resent tick): no second one.
    setTodoDone(noteId, 0, ticked.raw, true, at)
    expect(has()).toHaveLength(2)
    setTodoDone(noteId, 0, ticked.raw, false)
    expect(has()).toEqual(['- [ ] bins 🔁 every week'])
  })
})
