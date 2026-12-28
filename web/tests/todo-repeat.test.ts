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
    // 2026-12-25 is a Friday.
    expect(next('a 🔁 every weekday 📅 2026-12-25')).toBe('a 🔁 every weekday 📅 2026-12-28')
    expect(next('a 🔁 every Monday 📅 2026-12-28')).toBe('a 🔁 every Monday 📅 2027-01-04')
  })

  it('keeps to its day of the month after a shorter one', () => {
    const days = (text: string, n: number) => {
      const out: string[] = []
      for (let i = 0; i < n; i++) out.push(parseTodo((text = next(text)!)).day!)
      return out
    }
    expect(days('rent 🔁 every month 📅 2026-12-31', 5)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'])
    expect(days('a 🔁 every year 📅 2028-02-29', 4)).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
    // Said in the rule, as Obsidian Tasks writes it, only once it's needed.
    expect(next('a 🔁 every month 📅 2026-12-31')).toBe('a 🔁 every month 📅 2027-01-31')
    expect(next('a 🔁 every month 📅 2027-01-31')).toBe('a 🔁 every month on the 31st 📅 2027-02-28')
    expect(next('a 🔁 every 2 months on the 30th 📅 2026-12-30')).toBe('a 🔁 every 2 months on the 30th 📅 2027-02-28')
    expect(next('a 🔁 every month when done 📅 2026-12-01', '2027-01-31')).toBe('a 🔁 every month when done 📅 2027-02-28')
    expect(next('a 🔁 every week on the 3rd 📅 2026-12-20')).toBeNull()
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
    expect(ticked.line).toBe(line() + 1)
    expect(has()).toEqual(['- [ ] bins 🔁 every week 📅 2026-12-31', '- [x] bins 🔁 every week ✅ 2026-12-24'])
    // Ticked again (a resent tick): no second one.
    setTodoDone(noteId, 0, ticked.raw, true, at)
    expect(has()).toHaveLength(2)
    setTodoDone(noteId, 0, ticked.raw, false)
    expect(has()).toEqual(['- [ ] bins 🔁 every week'])
  })
})
