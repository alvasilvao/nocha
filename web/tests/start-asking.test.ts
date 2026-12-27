// Ask Nocha, and New job in an agent's menu (the Agents page): what the new thread's box starts with (components/threads/NewThread.tsx).
// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import { startMessage } from '#/components/threads/NewThread'
import { channelAt, hasThreadAt, withoutThread } from '#/lib/channel-link'
import { paneKey } from '#/lib/page-top'
import { keptText, setKeptText } from '#/lib/kept-text'

const box = () => keptText('new-thread:dm-assistant')
beforeEach(() => setKeptText('new-thread:dm-assistant', ''))

it('a start for the message; one nothing was added to is replaced', () => {
  startMessage()
  expect(box()).toBe('Nocha, help me create an agent or a job that can ')
  startMessage('Tutor')
  expect(box()).toBe('Nocha, give Tutor a new job: ')
  startMessage('Sports')
  expect(box()).toBe('Nocha, give Sports a new job: ')
})

it('what I wrote and didn’t send stays', () => {
  setKeptText('new-thread:dm-assistant', 'Nocha, give Tutor a new job: verbs')
  startMessage('Sports')
  startMessage()
  expect(box()).toBe('Nocha, give Tutor a new job: verbs')
})

it('a new thread is open over its DM, or the agents', () => {
  expect([hasThreadAt('/dms/assistant/new'), withoutThread('/dms/assistant/new'), channelAt('/dms/assistant/new')]).toEqual([true, '/dms/assistant', 'dm-assistant'])
  expect([hasThreadAt('/agents/new'), hasThreadAt('/agents/7'), hasThreadAt('/agents'), withoutThread('/agents/7'), channelAt('/agents/7')]).toEqual([true, true, false, '/agents', null])
  // The list stays as it is beside it, though the thread is a route of its own.
  expect(paneKey('/agents/7', '/agents/$thread')).toBe(paneKey('/agents', '/agents'))
})
