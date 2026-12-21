import { describe, expect, it } from 'vitest'
import { Conflict } from '#/server/notes.server'
import { ensureDaily, fillTemplate, formatDate, isoWeek, parseDaily } from '#/server/periodic.server'
import { addTodo, allTodos, removeLines, setTodoDone, todoHtml } from '#/server/todos.server'
import { read, vault } from './helpers'
import { ymd } from '#/lib/dates'
import formats from '../../tests/date-formats.json'

const day = (y: number, m: number, d: number, h = 9, min = 5) => new Date(y, m - 1, d, h, min, 7)

describe('dates', () => {
  it('formats the moment.js tokens Obsidian uses', () => {
    const d = day(2026, 12, 3)
    expect(formatDate(d, 'YYYY-MM-DD')).toBe('2026-12-03')
    expect(formatDate(d, 'dddd, MMMM Do YYYY')).toBe('Thursday, December 3rd 2026')
    expect(formatDate(d, 'ddd D MMM YY HH:mm:ss')).toBe('Thu 3 Dec 26 09:05:07')
    expect(formatDate(d, '[Week] W, gggg')).toBe('Week 49, 2026')
    // bin/note writes the same (tests/test_note.py reads this list too).
    for (const [fmt, expected] of Object.entries(formats.formats))
      expect(formats.dates.map((s) => formatDate(new Date(s), fmt)), fmt).toEqual(expected)
    expect(formatDate(day(2026, 12, 11), 'Do')).toBe('11th')
    expect(formatDate(day(2026, 12, 22), 'Do')).toBe('22nd')
  })

  it('numbers ISO weeks across year ends', () => {
    expect(isoWeek(day(2026, 12, 31))).toEqual({ year: 2026, week: 53 })
    expect(isoWeek(day(2027, 1, 1))).toEqual({ year: 2026, week: 53 })
    expect(isoWeek(day(2027, 1, 4))).toEqual({ year: 2027, week: 1 })
    expect(isoWeek(day(2024, 12, 30))).toEqual({ year: 2025, week: 1 })
  })

  it('reads a daily note id back to its day, and only real days', () => {
    expect(parseDaily('Daily/2026-12-14')?.getDate()).toBe(14)
    expect(parseDaily('Daily/2026-02-31')).toBeNull()
    expect(parseDaily('Inbox/2026-12-14')).toBeNull()
    expect(parseDaily('Daily/2026-12-14 notes')).toBeNull()
  })

  it('fills template placeholders', () => {
    expect(fillTemplate('# {{title}}\n{{date:dddd}} {{ DATE }}', 'T', day(2026, 12, 14))).toBe('# T\nMonday 2026-12-14')
  })

  it('makes a missing daily note from the template', () => {
    vault({ 'Templates/Daily': '# {{date:dddd D MMMM}}\n## Log\n' })
    expect(ensureDaily(day(2026, 12, 14))).toBe('Daily/2026-12-14')
    expect(read('Daily/2026-12-14')).toBe('# Monday 14 December\n## Log\n')
    // and leaves an existing one alone
    vault({ 'Daily/2026-12-14': 'mine' })
    ensureDaily(day(2026, 12, 14))
    expect(read('Daily/2026-12-14')).toBe('mine')
  })
})

describe('to-dos in notes', () => {
  it('finds checkboxes, not in frontmatter or code', () => {
    vault({
      A: ['---', 'x: - [ ] not this', '---', '- [ ] one', '  * [x] two', '1. [ ] three', '```', '- [ ] code', '```', '- [ ]', '- [] no'].join('\n'),
    })
    expect(allTodos().map((t) => [t.line, t.text, t.done])).toEqual([
      [3, 'one', false],
      [4, 'two', true],
      [5, 'three', false],
    ])
  })

  it('ticks and unticks in place', () => {
    vault({ A: 'intro\n- [ ] call the bank\n' })
    const today = ymd(new Date())
    expect(setTodoDone('A', 1, '- [ ] call the bank', true)).toEqual({ raw: `- [x] call the bank ✅ ${today}` })
    expect(read('A')).toBe(`intro\n- [x] call the bank ✅ ${today}\n`)
    setTodoDone('A', 1, `- [x] call the bank ✅ ${today}`, false)
    expect(read('A')).toBe('intro\n- [ ] call the bank\n')
  })

  it('finds a to-do that moved, and refuses one that changed', () => {
    vault({ A: 'new line\nintro\n- [ ] call the bank\n' })
    setTodoDone('A', 1, '- [ ] call the bank', true)
    expect(read('A')).toBe(`new line\nintro\n- [x] call the bank ✅ ${ymd(new Date())}\n`)
    expect(() => setTodoDone('A', 2, '- [ ] call the bank', true)).toThrow(Conflict)
  })

  it('adds a to-do as the last line of the day’s note, as if typed there', () => {
    vault({ 'Daily/2026-12-14': '## To do\n- [ ] a\n\nA paragraph.' })
    expect(addTodo('call\n the bank', day(2026, 12, 14))).toEqual({ noteId: 'Daily/2026-12-14', raw: '- [ ] call the bank' })
    expect(read('Daily/2026-12-14')).toBe('## To do\n- [ ] a\n\nA paragraph.\n- [ ] call the bank\n')
    addTodo('second', day(2026, 12, 14))
    expect(read('Daily/2026-12-14')).toBe('## To do\n- [ ] a\n\nA paragraph.\n- [ ] call the bank\n- [ ] second\n')
    addTodo('new day', day(2026, 12, 15))
    expect(read('Daily/2026-12-15')).toBe('- [ ] new day\n')
  })

  it('puts a to-do for a later day in that day’s note, and one for today or before in today’s', () => {
    vault({})
    expect(addTodo('pack 📅 2026-12-18 19:45-20:05', day(2026, 12, 17)).noteId).toBe('Daily/2026-12-18')
    expect(read('Daily/2026-12-18')).toBe('- [ ] pack 📅 2026-12-18 19:45-20:05\n')
    expect(addTodo('now 📅 2026-12-17', day(2026, 12, 17)).noteId).toBe('Daily/2026-12-17')
    expect(addTodo('late 📅 2026-12-01', day(2026, 12, 17)).noteId).toBe('Daily/2026-12-17')
  })

  it('removes lines only if they are still there', () => {
    vault({ A: 'a\n- [ ] b\nc' })
    expect(removeLines('A', ['- [ ] b'])).toBe(true)
    expect(read('A')).toBe('a\nc')
    expect(removeLines('A', ['- [ ] b'])).toBe(false)
  })
})

describe('a to-do’s links', () => {
  it('opens Nocha paths in place and other sites in a new tab', () => {
    expect(todoHtml('[it](/m/12)')).toBe('<a href="/m/12" data-internal>it</a>')
    // A [[link]] with a folder reads as the note's own name.
    expect(todoHtml('Call [[Person/Ana López]]')).toContain('>Ana López</a>')
    expect(todoHtml('Call [[Person/Ana López|Ana]]')).toContain('>Ana</a>')
    expect(todoHtml('[it](https://example.com/)')).toContain('target="_blank"')
  })

  it('doesn’t take //host or /\\host for a Nocha path', () => {
    for (const href of ['//evil.example/x', '/\\evil.example/x']) {
      const html = todoHtml(`[it](${href})`)
      expect(html, href).not.toContain('data-internal')
      expect(html, href).not.toContain('href')
    }
  })
})
