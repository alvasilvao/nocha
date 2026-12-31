// @vitest-environment happy-dom
import { router } from './ui'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CardsPage } from '#/components/CardsPage'

it('Esc closes the cards like X, leaving replies, dialogs and Shift+Esc alone', () => {
  const advance = vi.fn()
  const { unmount } = render(
    <CardsPage cards={['a']} at={0} card={() => ({ head: 'Updates', body: <textarea /> })} keep={{ label: 'Keep', go: advance }} mark={{ label: 'Mark', go: advance }} />,
  )
  const esc = { key: 'Escape' }
  fireEvent.keyDown(screen.getByRole('textbox'), esc)
  fireEvent.keyDown(document, { ...esc, shiftKey: true })
  const dialog = render(<div role="dialog" />)
  fireEvent.keyDown(document, esc)
  dialog.unmount()
  expect(router.navigate).not.toHaveBeenCalled()

  fireEvent.keyDown(document, esc)
  expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/' })
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(router.navigate.mock.calls[1]).toEqual(router.navigate.mock.calls[0])
  expect(advance).not.toHaveBeenCalled()
  unmount()
  fireEvent.keyDown(document, esc)
  expect(router.navigate).toHaveBeenCalledTimes(2)
})

it('the next two cards are built behind the front one, out of reach, and stay as they are when their turn comes', () => {
  const go = { label: 'Go', go: vi.fn() }
  const page = (at: number) => <CardsPage cards={['a', 'b', 'c', 'd']} at={at} card={(c) => ({ head: c, body: <textarea aria-label={c} /> })} keep={go} mark={go} />
  const { rerender } = render(page(0))
  const box = (name: string) => screen.queryByLabelText(name)
  const reachable = () => ['a', 'b', 'c', 'd'].filter((c) => box(c) && !box(c)!.closest('[inert]'))
  const next = box('b')
  expect(next).not.toBeNull()
  expect(box('c')).not.toBeNull()
  expect(box('d')).toBeNull()
  expect(reachable()).toEqual(['a'])

  rerender(page(1))
  expect(box('a')).toBeNull()
  expect(box('b')).toBe(next)
  expect(box('d')).not.toBeNull()
  expect(reachable()).toEqual(['b'])

  // Undo: back in front, the other behind it again.
  rerender(page(0))
  expect(box('b')).toBe(next)
  expect(reachable()).toEqual(['a'])
})

it('finishing a swipe after Undo cannot advance the newly visible card', async () => {
  const go = { label: 'Keep', go: vi.fn() }
  const page = (at: number) => <CardsPage cards={['a', 'b', 'c']} at={at} card={(c) => ({ head: c, body: null })} keep={go} mark={{ ...go, label: 'Mark' }} />
  const { rerender } = render(page(1))
  const card = screen.getByText('b').closest('[data-no-swipe-back]')!
  let finish!: () => void
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  const cancel = vi.fn()
  for (const el of [card, ...card.querySelectorAll('[data-swipe-side]')]) {
    Object.defineProperty(el, 'animate', { value: () => ({ finished }) })
    Object.defineProperty(el, 'getAnimations', { value: () => [{ cancel }] })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
  rerender(page(0))
  await act(async () => {
    finish()
    await finished
  })
  expect(go.go).not.toHaveBeenCalled()
  expect(cancel).toHaveBeenCalled()
})
