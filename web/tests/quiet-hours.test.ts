// Quiet hours: the window test, and what the Settings page may store.
import { describe, expect, it } from 'vitest'
import { checkUpdate, inQuietHours } from '#/lib/settings'

const at = (h: number, m = 0) => new Date(2026, 11, 15, h, m)

describe('inQuietHours', () => {
  it('a window across midnight', () => {
    const q = { quietFrom: '22:00', quietTo: '07:00' }
    expect(inQuietHours(q, at(22))).toBe(true)
    expect(inQuietHours(q, at(3))).toBe(true)
    expect(inQuietHours(q, at(6, 59))).toBe(true)
    expect(inQuietHours(q, at(7))).toBe(false)
    expect(inQuietHours(q, at(12))).toBe(false)
  })

  it('a window within the day', () => {
    const q = { quietFrom: '13:00', quietTo: '14:30' }
    expect(inQuietHours(q, at(13, 15))).toBe(true)
    expect(inQuietHours(q, at(14, 30))).toBe(false)
  })

  it('off when an end is empty or both are the same', () => {
    expect(inQuietHours({ quietFrom: '', quietTo: '07:00' }, at(3))).toBe(false)
    expect(inQuietHours({ quietFrom: '07:00', quietTo: '07:00' }, at(7))).toBe(false)
  })
})

describe('checkUpdate', () => {
  it('takes HH:MM or empty, refuses anything else', () => {
    expect(checkUpdate({ quietFrom: '22:00', quietTo: '' })).toEqual({ quietFrom: '22:00', quietTo: '' })
    expect(() => checkUpdate({ quietFrom: '25:00' })).toThrow()
    expect(() => checkUpdate({ quietTo: '7:00' })).toThrow()
  })
})
