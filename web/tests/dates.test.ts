import { describe, expect, it } from 'vitest'
import { clock, dailyNoteId, hm, pad, weekOf, ymd } from '#/lib/dates'

describe('dates', () => {
  const d = new Date(2026, 0, 5, 7, 3)
  it('formats days and times in local time', () => {
    expect(pad(7)).toBe('07')
    expect(ymd(d)).toBe('2026-01-05')
    expect(hm(d)).toBe('07:03')
    expect(hm(d, '')).toBe('0703')
    expect(dailyNoteId('Daily', d)).toBe('Daily/2026-01-05')
    expect(dailyNoteId('Journal/Days', d)).toBe('Journal/Days/2026-01-05')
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
})
