import { expect, test } from 'vitest'
import { parseTime } from '#/lib/time-input'

test('a typed time', () => {
  expect(parseTime('9')).toBe('09:00')
  expect(parseTime('930')).toBe('09:30')
  expect(parseTime('9:05')).toBe('09:05')
  expect(parseTime(' 23.59 ')).toBe('23:59')
  for (const bad of ['', '24', '12:60', '9:5', 'noon']) expect(parseTime(bad)).toBeNull()
})
