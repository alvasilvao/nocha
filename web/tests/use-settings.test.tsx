// @vitest-environment happy-dom
// Changing a setting (components/settings/use-settings.ts): shown at once, and back as it was, saying so, when it isn't saved.
import { router, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TidyTodosChoice } from '#/components/settings/TidyTodosChoice'
import { Profile } from '#/components/settings/Profile'
import { useSettings } from '#/components/settings/use-settings'
import { DEFAULT_SETTINGS } from '#/lib/settings'

function Page() {
  const { settings, change } = useSettings({ ...DEFAULT_SETTINGS, name: 'Ana', tidyTodos: 'off', mode: 'light' })
  return (
    <>
      <TidyTodosChoice settings={settings} change={change} />
      <Profile settings={settings} change={change} />
      <button type="button" onClick={() => void change({ mode: 'dark' })}>dark</button>
      <button type="button" onClick={() => void change({ mode: 'system' })}>system</button>
      <output>{settings.mode}</output>
    </>
  )
}
const tidy = () => screen.getByRole('switch')
const tidied = () => tidy().getAttribute('aria-checked')
const mode = () => [screen.getByRole('status').textContent, document.documentElement.dataset.mode]

it('saved: it stays, and the rest of Nocha hears of it', async () => {
  server.updateSettings.mockResolvedValue({})
  render(<Page />)
  fireEvent.click(tidy())
  expect(tidied()).toBe('true')
  await waitFor(() => expect(router.invalidate).toHaveBeenCalled())
  expect(server.updateSettings).toHaveBeenCalledExactlyOnceWith({ data: { tidyTodos: 'on' } })
  expect(tidied()).toBe('true')
})

it('not saved: it goes back, saying so', async () => {
  server.updateSettings.mockRejectedValue(new Error('disk full'))
  render(<Page />)
  fireEvent.click(tidy())
  await waitFor(() => expect(tidied()).toBe('false'))
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t save: disk full')
  expect(router.invalidate).not.toHaveBeenCalled()
})

it('two in a row not saved: back to what Nocha has, the page’s look too', async () => {
  server.updateSettings.mockRejectedValue(new Error('no'))
  render(<Page />)
  fireEvent.click(screen.getByText('dark'))
  fireEvent.click(screen.getByText('system'))
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2))
  expect(mode()).toEqual(['light', 'light'])
})

it('a name not saved leaves its box too', async () => {
  server.updateSettings.mockRejectedValue(new Error('no'))
  render(<Page />)
  const box = screen.getByLabelText<HTMLInputElement>('Name')
  fireEvent.change(box, { target: { value: 'Eva' } })
  fireEvent.blur(box)
  await waitFor(() => expect(box.value).toBe('Ana'))
  expect(toast.error).toHaveBeenCalledOnce()
})

it('no name chosen yet: the box starts empty, an emoji alone doesn’t choose one, and leaving the box saves it', async () => {
  const change = vi.fn().mockResolvedValue(true)
  render(<Profile settings={DEFAULT_SETTINGS} change={change} unchosen />)
  const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' })
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' })
  expect([box.value, button.disabled]).toEqual(['', true])
  fireEvent.click(screen.getByText('🦊'))
  expect(change).toHaveBeenLastCalledWith({ emoji: '🦊' })
  fireEvent.change(box, { target: { value: 'Ana' } })
  expect(button.disabled).toBe(false)
  fireEvent.blur(box)
  expect(change).toHaveBeenLastCalledWith({ name: 'Ana' })
})
