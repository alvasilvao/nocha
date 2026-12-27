// @vitest-environment happy-dom
// The page of Settings → Instructions.
import { pressToast, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Instructions } from '#/components/settings/Instructions'

const standard = { text: 'Default', hash: 'd', file: null, also: null, newDefault: null, canRestore: false }
const mine = { ...standard, text: 'Mine', hash: 'm', file: '.claude/AGENTS.md' }
const box = async () => (await screen.findByRole('textbox', { name: 'Instructions' })) as HTMLTextAreaElement

it('saves a change to the default, then resets it, with Undo', async () => {
  server.getInstructions.mockResolvedValue(standard)
  server.changeInstructions.mockResolvedValue(mine)
  server.dropMyInstructions.mockResolvedValue({ ...standard, canRestore: true })
  server.bringBackInstructions.mockResolvedValue(mine)
  render(<Instructions />)
  fireEvent.change(await box(), { target: { value: 'Mine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Reset to default' }))
  expect(server.changeInstructions).toHaveBeenCalledExactlyOnceWith({ data: { text: 'Mine', hash: 'd' } })
  await waitFor(async () => expect((await box()).value).toBe('Default'))
  expect(server.dropMyInstructions).toHaveBeenCalledExactlyOnceWith({ data: 'm' })
  pressToast()
  await waitFor(async () => expect((await box()).value).toBe('Mine'))
})

it('keeps what’s typed when a save fails, and when I keep mine over a new default', async () => {
  server.getInstructions.mockResolvedValue({ ...mine, newDefault: 'Newer' })
  server.changeInstructions.mockRejectedValue(new Error('no'))
  server.keepMyInstructions.mockResolvedValue(mine)
  render(<Instructions />)
  fireEvent.change(await box(), { target: { value: 'Typed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
  await waitFor(() => expect(screen.queryByText('Nocha has a new default')).toBeNull())
  expect((await box()).value).toBe('Typed')
})
