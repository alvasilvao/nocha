import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { ymd } from '#/lib/dates'
import { NOTES_DIR, refresh } from '#/server/notes-index.server'
import { noteTemplates, templateFor } from '#/server/note-templates.server'
import { ensureDaily } from '#/server/periodic.server'
import { allTodos } from '#/server/todos.server'

const write = (file: string, text: string) => {
  const to = path.join(NOTES_DIR, file)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(to, text)
  refresh({ force: true })
}
beforeEach(() => {
  for (const f of ['.obsidian', 'Templates', 'Extras', 'Work']) fs.rmSync(path.join(NOTES_DIR, f), { recursive: true, force: true })
})

it('the notes in Templates, by name, and those in folders in it', () => {
  write('Templates/Meeting.md', 'x')
  write('Templates/Work/Call.md', 'x')
  write('Work/Not one.md', 'x')
  expect(noteTemplates()).toEqual({ folder: 'Templates', templates: [{ id: 'Templates/Work/Call', title: 'Call', folder: 'Work' }, { id: 'Templates/Meeting', title: 'Meeting', folder: '' }] })
})

it('the folder and the formats set in Obsidian', () => {
  write('.obsidian/templates.json', JSON.stringify({ folder: 'Extras/Mine', dateFormat: 'DD/MM/YYYY' }))
  write('Extras/Mine/Meeting.md', '{{title}} {{date}} {{date:YYYY}}')
  const [, m, d] = ymd(new Date()).split('-')
  const y = new Date().getFullYear()
  expect(noteTemplates().templates.map((t) => t.id)).toEqual(['Extras/Mine/Meeting'])
  expect(templateFor('Extras/Mine/Meeting', 'Work/With Ana')).toBe(`With Ana ${d}/${m}/${y} ${y}`)
  for (const bad of ['null', '[]', '{', '{"folder": 3}']) {
    write('.obsidian/templates.json', bad)
    expect(noteTemplates().folder, bad).toBe('Templates')
  }
})

it('a daily note’s day, not today', () => {
  write('Templates/Day.md', '{{title}} {{date}}\r\nend')
  expect(templateFor('Templates/Day', ensureDaily(new Date(2026, 2, 4)))).toBe('2026-03-04 2026-03-04\nend')
})

it('gives only templates', () => {
  write('Work/Not one.md', 'x')
  for (const id of ['Work/Not one', 'Templates/../Work/Not one', 'Templates/None']) expect(() => templateFor(id, 'a')).toThrow('gone')
})

it('a template’s to-dos aren’t to do', () => {
  write('Templates/Meeting.md', '- [ ] send the notes of it')
  write('Work/Real.md', '- [ ] a real one of it')
  expect(allTodos().map((t) => t.text).filter((t) => t.endsWith('of it'))).toEqual(['a real one of it'])
})
