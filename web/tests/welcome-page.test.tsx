// @vitest-environment happy-dom
// Welcome's button (components/settings/Welcome.tsx): to the first step left of Finish setting up, gone once none is.
import { root } from './ui'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SetupStep } from '#/functions/welcome'

vi.doMock('#/components/SetupStepLink', () => ({
  SetupStepLink: ({ step, children }: { step: string; children: React.ReactNode }) => <a href={`/${step}`}>{children}</a>,
}))
const { Welcome } = await import('#/components/settings/Welcome')

const link = (left: SetupStep[]) => {
  Object.assign(root, { setup: { left, done: [], did: [], channel: null } })
  render(<Welcome />)
  const a = screen.queryByRole('link')
  return a && [a.getAttribute('href'), a.textContent?.trim()]
}

it('goes to the first step left', () => expect(link(['write', 'claude', 'channel'])).toEqual(['/claude', 'Set up Nocha']))
it('names it once only those for when you want are left', () => expect(link(['voice', 'explore'])).toEqual(['/explore', 'Next: Explore your notes']))
it('isn’t there once nothing is', () => expect(link([])).toBeNull())
