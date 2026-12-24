// @vitest-environment happy-dom
// A channel's About panel (components/ChannelAbout.tsx): always the channel on screen's, however late an answer comes.
import { server } from './ui'
import { act, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ChannelAboutButton } from '#/components/ChannelAbout'

const about = (folder: string) => ({ about: { kind: 'notes', folder, jobs: [], rules: null }, now: Date.now() })
const panel = (channelId: string, open = true) => <ChannelAboutButton channelId={channelId} name={`#${channelId}`} icon="🎻" open={open} onOpenChange={() => {}} />

it('a late answer for the channel left behind isn’t shown under the new one', async () => {
  const answer: Record<string, (v: unknown) => void> = {}
  server.getChannelAbout.mockImplementation(({ data }: { data: string }) => new Promise((r) => (answer[data] = r)))
  const { rerender } = render(panel('italian'))
  rerender(panel('music'))
  await act(async () => answer.music!(about('Music')))
  await act(async () => answer.italian!(about('Italian')))
  expect(screen.getByText('Music/')).toBeTruthy()
  expect(screen.queryByText('Italian/')).toBeNull()
})

it('not read: says so, and is asked again when it’s opened again', async () => {
  server.getChannelAbout.mockRejectedValueOnce(new Error('no')).mockResolvedValue(about('Music'))
  const { rerender } = render(panel('music'))
  expect(await screen.findByText('Couldn’t read this channel.')).toBeTruthy()
  rerender(panel('music', false))
  rerender(panel('music'))
  expect(await screen.findByText('Music/')).toBeTruthy()
})

it('a refresh that fails leaves what was there', async () => {
  server.getChannelAbout.mockResolvedValueOnce(about('Music')).mockRejectedValue(new Error('no'))
  const { rerender } = render(panel('music'))
  await screen.findByText('Music/')
  rerender(panel('music', false))
  rerender(panel('music'))
  await waitFor(() => expect(server.getChannelAbout.mock.calls.length).toBeGreaterThan(1))
  await act(async () => {})
  expect(screen.getByText('Music/')).toBeTruthy()
})
