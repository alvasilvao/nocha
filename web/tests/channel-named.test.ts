import { expect, it } from 'vitest'
import { channelWords, namedIn } from '#/lib/channel-named'

it('a channel by its ~name, a DM by its agent’s name', () => {
  const channels = [{ name: 'football', dm: null }, { name: 'dm-assistant', dm: { label: 'Nocha' } }, { name: 'dm-tutor', dm: { label: 'Tutor' } }]
  expect(['football', 'dm-assistant', 'dm-tutor'].map((n) => namedIn(channels, n))).toEqual(['~football', 'Nocha', 'Tutor'])
  expect([namedIn(undefined, 'dm-assistant'), channelWords('dm-assistant', null)]).toEqual(['Nocha', 'Nocha'])
})
