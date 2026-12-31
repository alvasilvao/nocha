// @vitest-environment happy-dom
// Going through the cards of Catch up and New in notes, and back with Undo (hooks/use-cards-pass.ts).
import { enqueue, pressToast, router, toast } from './ui'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { useCardsPass } = await import('#/hooks/use-cards-pass')
const open = () => renderHook(() => useCardsPass('/catch-up', ['a', 'b', 'c']))
const yes = vi.fn(async (_key: string) => true)

// Each look at the clock is a second later, so taps in a row aren't a double tap.
let clock = 0
beforeEach(() => void vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000)))
afterEach(() => void vi.restoreAllMocks())

it('Undo goes back a card, and undoes its mark only if it was marked', async () => {
  const { result } = open()
  expect(result.current.undo).toBeUndefined()
  await act(async () => result.current.next(yes))
  await act(async () => result.current.next())
  expect(result.current).toMatchObject({ card: 'c', marked: 1 })
  await act(async () => result.current.undo!())
  expect(result.current.card).toBe('b')
  expect(enqueue).not.toHaveBeenCalled()
  await act(async () => result.current.undo!())
  expect(result.current).toMatchObject({ card: 'a', marked: 0 })
  expect(enqueue).toHaveBeenCalledWith({ kind: 'reads-undo', undoKey: yes.mock.lastCall![0] })
})

it('moves on before the mark is sent, and back before the undo is', async () => {
  const { result } = open()
  const never = () => new Promise<never>(() => {})
  await act(async () => result.current.next(never))
  expect(result.current).toMatchObject({ card: 'b', marked: 1 })
  enqueue.mockImplementation(never)
  await act(async () => result.current.undo!())
  expect(result.current).toMatchObject({ card: 'a', marked: 0 })
})

it('a card that couldn’t be marked counts as kept unread', async () => {
  const { result } = open()
  await act(async () => result.current.next(async () => false))
  expect(result.current).toMatchObject({ card: 'b', marked: 0 })
  await act(async () => result.current.undo!())
  expect(enqueue).not.toHaveBeenCalled()
})

it('a double tap marks one', async () => {
  vi.spyOn(Date, 'now').mockReturnValue((clock += 1000))
  const { result } = open()
  await act(async () => result.current.next(yes))
  await act(async () => result.current.next(yes))
  expect(result.current.card).toBe('b')
})

it('Undo in the closing toast opens the page at the last card, once', async () => {
  const first = open()
  for (let n = 0; n < 3; n++) await act(async () => first.result.current.next(yes))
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

it('Back from anything opened from a card returns to it, where it was; opened anew, it starts over', async () => {
  const page = (key: string) => Object.assign(router.history.location, { state: { __TSR_key: key } })
  const go = (key: string, pass: ReturnType<typeof open>) => {
    const [, onNavigate] = (router.subscribe.mock.calls as unknown as [string, (e: object) => void][]).filter(([e]) => e === 'onBeforeNavigate').at(-1)!
    onNavigate({ fromLocation: { pathname: '/catch-up', state: { __TSR_key: key } }, pathChanged: true })
    pass.unmount()
  }
  page('one')
  const first = open()
  await act(async () => first.result.current.next(yes))
  const scroller = document.body.appendChild(Object.assign(document.createElement('div'), { scrollTop: 120 }))
  scroller.dataset.cardsScroll = ''
  go('one', first)
  scroller.remove()

  const back = open()
  expect(back.result.current).toMatchObject({ card: 'b', marked: 1, startAt: 120 })
  back.unmount()
  page('two')
  expect(open().result.current.card).toBe('a')
})

it('loads the list that comes after from the last two cards, and again once a mark is in', async () => {
  router.state.location.pathname = '/catch-up'
  const onResolved = () => (router.subscribe.mock.calls as unknown as [string, () => void][]).filter(([e]) => e === 'onResolved').at(-1)
  router.subscribe.mockClear()
  router.preloadRoute.mockClear()
  const { result } = open()
  expect(router.preloadRoute).not.toHaveBeenCalled()
  expect(onResolved()).toBeUndefined()
  await act(async () => result.current.next(yes))
  expect(router.preloadRoute).toHaveBeenCalledExactlyOnceWith({ to: '/catch-up/all/{-$thread}' })
  onResolved()![1]()
  expect(router.preloadRoute).toHaveBeenCalledTimes(2)
  // Gone to another page: nothing to get ready.
  router.state.location.pathname = '/'
  onResolved()![1]()
  expect(router.preloadRoute).toHaveBeenCalledTimes(2)
})
