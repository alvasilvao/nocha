// The rules the scripts have too (lib/, in Python), on the cases they share: tests/same-rules.json.
import { expect, it } from 'vitest'
import { DAYS, parseEntry } from '#/lib/schedule-words'
import { tagsOf } from '#/lib/tags'
import { parseTodo } from '#/lib/todo-fields'
import { isPrivateAddress } from '#/server/link-titles.server'
import { scanTodos } from '#/server/todos.server'
import cases from '../../tests/same-rules.json'

it('to-dos', () => {
  const found = scanTodos([{ id: 'x', body: cases.todos.text, mtime: 0 }])
  expect(found.map((t) => [t.done, t.text, parseTodo(t.text).day ?? null])).toEqual(cases.todos.found)
})

it.each(cases.tags as [string, string[]][])('tags: %j', (text, found) => expect(tagsOf(text)).toEqual(found))

it('schedules', () => {
  for (const [entry, days, time, date] of cases.schedules.same as [string, number[], string, number | null][])
    expect(parseEntry(entry), entry).toEqual({ days: days.map((d) => DAYS[d]), time, ...(date ? { date } : {}) })
  for (const entry of cases.schedules.refused) expect(parseEntry(entry), entry).toBeNull()
})

it('addresses', () => {
  for (const ip of cases.addresses.public) expect(isPrivateAddress(ip), ip).toBe(false)
  for (const ip of cases.addresses.private) expect(isPrivateAddress(ip), ip).toBe(true)
})
