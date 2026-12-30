import { describe, expect, it } from 'vitest'
import { clock, hm, pad, shortWhen, timelineOrder, weekOf, ymd } from '#/lib/dates'

describe('dates', () => {
  const d = new Date(2026, 0, 5, 7, 3)
  it('formats days and times in local time', () => {
    expect(pad(7)).toBe('07')
    expect(ymd(d)).toBe('2026-01-05')
    expect(hm(d)).toBe('07:03')
    expect(hm(d, '')).toBe('0703')
  })
  it('shows a duration as m:ss', () => {
    expect(clock(65_400)).toBe('1:05')
    expect(clock(-5)).toBe('0:00')
  })

  it('numbers weeks as ISO 8601 does', () => {
    expect(weekOf(new Date(2026, 11, 16))).toBe(51) // Wed 16 Dec 2026
    expect(weekOf(new Date(2026, 11, 14))).toBe(51) // its Monday
    expect(weekOf(new Date(2026, 11, 20))).toBe(51) // its Sunday
    expect(weekOf(new Date(2026, 0, 1))).toBe(1) // Thu 1 Jan 2026
    expect(weekOf(new Date(2027, 0, 1))).toBe(53) // Fri 1 Jan 2027: 2026's last week
    expect(weekOf(new Date(2027, 0, 4))).toBe(1)
    expect(weekOf(new Date(2024, 11, 30))).toBe(1) // Mon 30 Dec 2024: 2025's first week
  })
  it('orders a channel by the days its notes are about, not when they were made', () => {
    const t = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime()
    // The daily channel on Dec 21: the 21st's and 19th's notes made on the 18th, the 20th's moved to an old id.
    const rows = [
      { id: 74, created_at: t(18, 0, 19), note_id: 'Daily/2026-12-18' },
      { id: 88, created_at: t(20), note_id: 'Daily/2026-12-20' },
      { id: 114, created_at: t(18, 22), note_id: 'Daily/2026-12-21' },
      { id: 115, created_at: t(18, 22), note_id: 'Daily/2026-12-19' },
      { id: 131, created_at: t(19, 10), note_id: 'Daily/2026-12-22' },
      { id: 140, created_at: t(19, 12), note_id: null }, // a plain post on the 19th
      { id: 141, created_at: t(19, 9), note_id: 'Daily/2026-12-19 Ride' }, // made that day: at its time
    ]
    expect(timelineOrder(rows).map((r) => r.id)).toEqual([74, 115, 141, 140, 88, 114, 131])
  })
})

it('says when, in a list, as British English writes dates, but with three letters for September as for the others', () => {
  const back = (n: number) => new Date(new Date().setHours(12, 0, 0, 0)).setDate(new Date().getDate() - n)
  const as = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString('en-GB', o).replace('Sept', 'Sep')
  expect(shortWhen(back(0))).toBe('12:00')
  expect(shortWhen(back(1))).toBe('Yesterday')
  for (let n = 2; n < 7; n++) expect(shortWhen(back(n))).toBe(as(back(n), { weekday: 'short' }))
  for (let n = 7; n < 380; n++) {
    expect(shortWhen(back(n))).toBe(as(back(n), { day: 'numeric', month: 'short' }))
    expect(shortWhen(back(n), { year: true })).toBe(as(back(n), { day: 'numeric', month: 'short', year: n > 300 ? 'numeric' : undefined }))
  }
})

it('since then: never "in 3s"', async () => {
  const { sinceThen } = await import('#/lib/dates')
  const now = Date.now()
  expect([now + 3000, now, now - 59_000, now - 180_000].map((t) => sinceThen(t, now))).toEqual(['just now', 'just now', 'just now', '3m ago'])
})
