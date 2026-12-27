import { expect, it } from 'vitest'
import { postDay, withoutDay } from '#/lib/post-title'
import { longDay } from '#/lib/dates'

const day = '2026-12-27'

it('a title without the day it’s under', () => {
  expect(withoutDay('📚 Picks — Sunday 2026-12-27', day)).toBe('📚 Picks')
  expect(withoutDay('<h1>Bang, drop, again — Sunday 2026-12-27</h1>\n', day)).toBe('<h1>Bang, drop, again</h1>\n')
  expect(withoutDay('Picks - 2026-12-27', day)).toBe('Picks')
})

it('only the day: its weekday stays', () => {
  expect(withoutDay('<h1>☀️ Sunday 2026-12-27</h1>', day)).toBe('<h1>☀️ Sunday</h1>')
  expect(withoutDay('2026-12-27', day)).toBe('2026-12-27')
  expect(withoutDay('<h1>2026-12-27</h1>', day)).toBe('<h1>2026-12-27</h1>')
})

it('another day’s date, or none, is left as it is', () => {
  expect(withoutDay('Trip — Friday 2027-01-01', day)).toBe('Trip — Friday 2027-01-01')
  expect(withoutDay('Lesson 12: asking the way', day)).toBe('Lesson 12: asking the way')
})

it('the day a post is about: its note’s, or when it was made', () => {
  const createdAt = new Date(2026, 11, 28, 1).getTime()
  expect(postDay({ noteId: 'Jobs/Picks/2026-12-27', createdAt })).toBe(day)
  expect(postDay({ noteId: null, createdAt })).toBe('2026-12-28')
  expect(longDay(day)).toBe('Sunday 27 December')
})
