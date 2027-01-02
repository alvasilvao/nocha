// @vitest-environment happy-dom
// Settings → Profile, the time zone: this device's, offered when Nocha is in another.
import { router, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TimeZone } from '#/components/settings/TimeZone'

const before = process.env.TZ
beforeEach(() => void (process.env.TZ = 'America/Santiago'))
afterEach(() => {
  if (before === undefined) delete process.env.TZ
  else process.env.TZ = before
})
const shown = () => screen.getByRole('combobox', { name: 'Time zone' }).textContent

it('takes this device’s in a tap', async () => {
  server.chooseTimeZone.mockResolvedValue(undefined)
  render(<TimeZone zone="Europe/Stockholm" />)
  expect(shown()).toBe('Europe/Stockholm')
  expect(screen.getByText('This device is in America/Santiago')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Use it' }))
  await waitFor(() => expect(router.invalidate).toHaveBeenCalled())
  expect(server.chooseTimeZone).toHaveBeenCalledExactlyOnceWith({ data: 'America/Santiago' })
  expect(shown()).toBe('America/Santiago')
  expect(screen.queryByRole('button', { name: 'Use it' })).toBeNull()
})

it('finds any other by its city', async () => {
  server.chooseTimeZone.mockResolvedValue(undefined)
  render(<TimeZone zone="America/Santiago" />)
  expect(screen.queryByRole('button', { name: 'Use it' })).toBeNull()
  fireEvent.click(screen.getByRole('combobox', { name: 'Time zone' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new york' } })
  fireEvent.click(screen.getByRole('option'))
  await waitFor(() => expect(server.chooseTimeZone).toHaveBeenCalledExactlyOnceWith({ data: 'America/New_York' }))
})

it('not saved: as it was, saying so', async () => {
  server.chooseTimeZone.mockRejectedValue(new Error('disk full'))
  render(<TimeZone zone="Europe/Stockholm" />)
  fireEvent.click(screen.getByRole('button', { name: 'Use it' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(shown()).toBe('Europe/Stockholm')
})
