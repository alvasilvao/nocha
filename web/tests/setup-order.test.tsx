// @vitest-environment happy-dom
// Finish setting up goes one step after the next, in the list's own order: the button at the end of each step
// (components/SetupNext.tsx), and Skip on the optional ones (components/LookAround.tsx).
import { root, server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { SetupStep } from '#/functions/welcome'

vi.doMock('#/components/SetupStepLink', () => ({
  SetupStepLink: ({ step, children }: { step: string; children: React.ReactNode }) => <a href={`/${step}`}>{children}</a>,
}))
const { LookAround, WantEnd } = await import('#/components/LookAround')
const { FIRST, nextStep } = await import('#/lib/setup-steps')
const { WANT } = await import('#/lib/look-around')

const LIST: SetupStep[] = [...FIRST, ...WANT]
const setup = (left: SetupStep[], done: SetupStep[] = []) => Object.assign(root, { setup: { left, done, did: [], channel: null } })
const next = () => screen.queryByRole('link')?.textContent?.trim()

beforeEach(() => void setup([...WANT]))

it('leads through the whole list, none left out', () => {
  const went: SetupStep[] = [LIST[0]]
  for (;;) {
    const at = went[went.length - 1]
    const to = nextStep(LIST.filter((s) => !went.includes(s)), at)
    if (!to) break
    went.push(to)
  }
  expect(went).toEqual(LIST)
})

it('begun in the middle: on to the one below, what it needs first, and at the end what was left above', () => {
  expect(nextStep(['channel', 'dm', 'calendar', 'section'], 'explore')).toBe('calendar')
  expect(nextStep(['write', 'calendar'], 'explore')).toBe('write')
  expect(nextStep(['channel', 'dm'], 'section')).toBe('channel')
  expect(nextStep([], 'section')).toBeNull()
})

it('Try a channel leads to Message Nocha', () => {
  setup(['dm', 'explore'], ['channel'])
  render(<LookAround step="channel" />)
  expect(next()).toBe('Next: Message Nocha')
})

it('a skipped step leads on too', () => {
  const page = render(<LookAround step="explore" />)
  setup(WANT.filter((s) => s !== 'explore'))
  page.rerender(<LookAround step="explore" className="x" />)
  expect(next()).toBe('Next: Learn the shortcuts')
})

it('an optional step’s page: Skip while it’s left, then the way on', async () => {
  const page = render(<WantEnd step="calendar" />)
  expect(next()).toBeUndefined()
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  await waitFor(() => expect(server.skipWantSteps).toHaveBeenCalledWith({ data: { steps: ['calendar'], skip: true } }))
  setup(['phone', 'voice', 'section'])
  page.rerender(<WantEnd step="calendar" className="x" />)
  expect(next()).toBe('Next: Add a phone or laptop')
})

it('has the shortcuts only on a computer', () => {
  const touch = vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: q.includes('coarse') }) as MediaQueryList)
  setup(['keys', 'calendar'], ['explore'])
  const phone = render(<LookAround step="explore" />)
  expect(next()).toBe('Next: Show your calendar')
  phone.unmount()
  expect(render(<LookAround step="keys" />).container.textContent).toBe('')
  touch.mockRestore()
  render(<LookAround step="keys" />)
  expect(screen.getByText(/jump to a note/)).toBeTruthy()
})

it('says nothing on the page of a step done before', () => {
  setup(['phone'], ['dm'])
  const { container } = render(<WantEnd step="dm" />)
  expect(container.textContent).toBe('')
})
