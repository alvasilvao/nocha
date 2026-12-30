// Which notes have the Journal's _ in place of a note's : (components/NoteSign.tsx).
import { expect, it } from 'vitest'
import { isDailyNote } from '#/lib/note-links'

it('a day in the daily notes’ folder is a daily note, by its id or its address', () => {
  expect(isDailyNote('Daily/2026-12-29', 'Daily')).toBe(true)
  expect(isDailyNote('daily/2026-12-29', 'Daily')).toBe(true)
  expect(isDailyNote('my-notes/days/2026-12-29', 'My notes/Days')).toBe(true)
})

it('a day put away in a folder in there still is', () => {
  expect(isDailyNote('Daily/Old/2026-12-29', 'Daily')).toBe(true)
})

it('another note there, a day in another folder, or a day’s thread, is not', () => {
  for (const id of ['Daily/Ideas', 'Daily/Threads/2026-12-29', 'Jobs/Football/2026-12-29', '2026-12-29', '']) expect(isDailyNote(id, 'Daily')).toBe(false)
})
