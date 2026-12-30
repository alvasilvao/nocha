// @vitest-environment happy-dom
import { router } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CardsPage } from '#/components/CardsPage'

it('Esc closes the cards like X, leaving replies, dialogs and Shift+Esc alone', () => {
  const advance = vi.fn()
  const { unmount } = render(
    <CardsPage at={0} left={2} head="Updates" keep={{ label: 'Keep', go: advance }} mark={{ label: 'Mark', go: advance }}>
      <textarea />
    </CardsPage>,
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
