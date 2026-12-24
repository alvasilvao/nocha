// The To-do page's deadline sections (lib/todo-fields.ts deadlineOf).
import { expect, test } from 'vitest'
import { DEADLINES, deadlineOf, orderSections } from '#/lib/todo-fields'

test('a day falls in its section, weeks starting on Monday', () => {
  const thu = '2026-12-24'
  expect(deadlineOf('2026-12-23', thu)).toBe('Overdue')
  expect(deadlineOf('2026-12-24', thu)).toBe('Today')
  expect(deadlineOf('2026-12-25', thu)).toBe('Tomorrow')
  expect(deadlineOf('2026-12-27', thu)).toBe('This week')
  expect(deadlineOf('2026-12-28', thu)).toBe('Next week')
  expect(deadlineOf('2027-01-03', thu)).toBe('Next week')
  expect(deadlineOf('2027-01-04', thu)).toBe('Later')
  // On a Sunday the next day is Tomorrow, and the rest of that week is next week.
  expect(deadlineOf('2026-12-28', '2026-12-27')).toBe('Tomorrow')
  expect(deadlineOf('2026-12-29', '2026-12-27')).toBe('Next week')
})

test('to-dos without a date come after Today and before Tomorrow', () => {
  const s = (title: string) => ({ title })
  const titles = (deadlines: readonly string[], undated: string[]) => orderSections(deadlines.map(s), undated.map(s)).map((g) => g.title)
  expect(titles(DEADLINES, ['A note', 'B note'])).toEqual(['Overdue', 'Today', 'A note', 'B note', 'Tomorrow', 'This week', 'Next week', 'Later'])
  expect(titles(['Later'], ['A note'])).toEqual(['A note', 'Later'])
  expect(titles(['Today', 'Later'], [])).toEqual(['Today', 'Later'])
})
