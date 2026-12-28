// A channel's address and a DM's (lib/channel-link.ts), and reading them back.
import { describe, expect, it } from 'vitest'
import { channelAt, channelHref, channelLink, hasThreadAt, withoutThread } from '#/lib/channel-link'

describe('a channel’s address', () => {
  it('is /channels/<name>, a DM’s /dms/<agent>, with the thread after it', () => {
    expect(channelHref('football')).toBe('/channels/football')
    expect(channelHref('football', 12)).toBe('/channels/football/12')
    expect(channelHref('dm-assistant')).toBe('/dms/nocha')
    expect(channelHref('dm-assistant', 12)).toBe('/dms/nocha/12')
    expect(channelLink('dm-tutor', 3)).toEqual({ to: '/dms/$agent/{-$thread}', params: { agent: 'tutor', thread: '3' } })
    expect(channelLink('football')).toEqual({ to: '/channels/$channel/{-$thread}', params: { channel: 'football', thread: undefined } })
  })

  it('reads back to the channel’s name', () => {
    for (const name of ['football', 'dm-assistant', 'año nuevo'])
      for (const path of [channelHref(name), channelHref(name, 7)]) expect(channelAt(path)).toBe(name)
    expect(channelAt('/notes/channels/football')).toBeNull()
    expect(channelAt('/')).toBeNull()
  })

  it('has the default agent as nocha, never its id; an agent with that id keeps an address of its own', () => {
    expect(channelLink('dm-assistant').params).toEqual({ agent: 'nocha', thread: undefined })
    expect(channelAt('/dms/nocha')).toBe('dm-assistant')
    expect(channelAt(channelHref('dm-nocha'))).toBe('dm-nocha')
  })

  it('knows a thread from its channel', () => {
    expect(hasThreadAt('/dms/nocha/7')).toBe(true)
    expect(hasThreadAt('/channels/football')).toBe(false)
    expect(withoutThread('/dms/nocha/7')).toBe('/dms/nocha')
    expect(withoutThread('/channels/football/7')).toBe('/channels/football')
    expect(withoutThread('/notes/a/7')).toBe('/notes/a/7')
  })

  it('knows one on the Threads page, which is no channel', () => {
    expect(hasThreadAt('/threads/7')).toBe(true)
    expect(hasThreadAt('/threads')).toBe(false)
    expect([hasThreadAt('/catch-up/all/7'), hasThreadAt('/catch-up/all'), hasThreadAt('/catch-up'), withoutThread('/catch-up/all/7'), channelAt('/catch-up/all/7')]).toEqual([true, false, false, '/catch-up/all', null])
    expect(withoutThread('/threads/7')).toBe('/threads')
    expect(channelAt('/threads/7')).toBeNull()
  })
})
