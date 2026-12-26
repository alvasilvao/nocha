// @vitest-environment happy-dom
// Going through the cards of Catch up and New in notes, and back with Undo (hooks/use-cards-pass.ts).
import { enqueue, pressToast, router, toast } from './ui'
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const { useCardsPass } = await import('#/hooks/use-cards-pass')
const open = () => renderHook(() => useCardsPass('/catch-up', ['a', 'b', 'c']))
const yes = vi.fn(async (_key: string) => true)

it('Undo goes back a card, and undoes its mark only if it was marked', async () => {
  const { result } = open()
  expect(result.current.undo).toBeUndefined()
  await act(() => result.current.next(yes))
  await act(() => result.current.next())
  expect(result.current).toMatchObject({ card: 'c', marked: 1 })
  await act(() => result.current.undo!())
  expect(result.current.card).toBe('b')
  expect(enqueue).not.toHaveBeenCalled()
  await act(() => result.current.undo!())
  expect(result.current).toMatchObject({ card: 'a', marked: 0 })
  expect(enqueue).toHaveBeenCalledWith({ kind: 'reads-undo', undoKey: yes.mock.lastCall![0] })
})

it('stays on a card that couldn’t be marked, and a double tap marks one', async () => {
  const { result } = open()
  await act(() => result.current.next(async () => false))
  expect(result.current.card).toBe('a')
  await act(async () => void (await Promise.all([result.current.next(yes), result.current.next(yes)])))
  expect(result.current.card).toBe('b')
})

it('Undo in the closing toast opens the page at the last card, once', async () => {
  const first = open()
  for (let n = 0; n < 3; n++) await act(() => first.result.current.next(yes))
  expect(first.result.current.card).toBeUndefined()
  toast('done', { action: first.result.current.undoInToast() })
  first.unmount()
  await pressToast()
  expect(router.navigate).toHaveBeenCalledWith({ to: '/catch-up' })
  const again = open()
  expect(again.result.current).toMatchObject({ card: 'c', marked: 2 })
  again.unmount()
  expect(open().result.current.card).toBe('a')
})
