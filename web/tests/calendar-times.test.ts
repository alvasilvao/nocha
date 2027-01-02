// A to-do's times on a device in another time zone than Nocha's (lib/calendar.ts): as its line says them.
import { expect, it } from 'vitest'
import { minutesOf, timesOf } from '#/lib/calendar'
import type { CalItem } from '#/functions/calendar'

const fields = { text: 'x', day: '2026-12-20', start: 14 * 60, end: 24 * 60, remind: null, doneOn: null }
// Nocha's 14:00 is another hour here.
const todo = { id: 't', day: '2026-12-20', kind: 'todo', title: 'x', time: new Date(2026, 11, 20, 5).getTime(), end: new Date(2026, 11, 20, 15).getTime(), fields } as unknown as CalItem

it('a to-do is at the time written, whatever this device’s clock', () => {
  expect(minutesOf(todo)).toEqual({ start: 840, end: 1440 })
  expect(timesOf(todo)).toEqual({ start: '14:00', end: '00:00' })
  expect(minutesOf({ ...todo, time: null })).toBeNull()
})

it('anything else is at this device’s time', () => {
  expect(minutesOf({ ...todo, kind: 'event', fields: undefined })).toEqual({ start: 300, end: 900 })
})
