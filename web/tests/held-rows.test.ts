import { expect, it } from 'vitest'
import { heldRows } from '#/lib/held-rows'

const row = (id: string, time = '09:00') => ({ id, title: id.split('/').pop()!, day: '2026-01-05', time })
const list = [row('a', '10:00'), row('Work/b', '09:30'), row('c')]

it('keeps the order and the times, and shows each as it is now', () => {
  const now = [{ ...row('c', '11:00'), title: 'C!' }, row('new', '10:30'), row('a', '10:00'), row('Work/b', '09:30')]
  expect(heldRows(list, list, now)).toEqual([list[0], list[1], { ...list[2], title: 'C!' }])
})

it('a renamed one, one moved, and a deleted one', () => {
  const renamed = [row('a', '10:00'), row('Work/better', '11:00'), row('c')]
  expect(heldRows(list, list, renamed).map((r) => r.id)).toEqual(['a', 'Work/better', 'c'])
  expect(heldRows(list, list, renamed)[1].time).toBe('09:30')
  // A folder renamed, and another note opened meanwhile.
  expect(heldRows(list, list, [row('x'), row('Home/b'), row('a'), row('c')]).map((r) => r.id)).toEqual(['a', 'Home/b', 'c'])
  expect(heldRows(list, list, [row('a'), row('c')]).map((r) => r.id)).toEqual(['a', 'c'])
  // One opened before isn't taken for one deleted now.
  const seen = [row('x'), ...list]
  expect(heldRows(list, seen, [row('x'), row('a'), row('c')]).map((r) => r.id)).toEqual(['a', 'c'])
})
