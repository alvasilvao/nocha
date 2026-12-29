// @vitest-environment happy-dom
// ⌃⌘ or Ctrl+Alt with 1 to 9: the side panel's first nine channels and DMs (lib/switcher.ts `numbered`).
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelSummary } from '#/functions/channels'
import { numbered } from '#/lib/switcher'
import { router } from './ui'

const { QuickSwitcher } = await import('#/components/QuickSwitcher')

const ch = (id: string, dm?: string) => ({ id, name: id, icon: '#', unread: 0, muted: false, starred: false, dm: dm ? { label: dm, icon: '🤖' } : null }) as unknown as ChannelSummary
const channels = [ch('daily'), ch('dm-zoe', 'Zoe'), ch('dm-assistant', 'Nocha'), ch('dm-ana', 'Ana'), ch('news'), ch('trips'), ch('work')]
const star = (ref: string) => ({ kind: 'channel' as const, ref })

describe('numbered', () => {
  const ids = (...a: Parameters<typeof numbered<ChannelSummary>>) => numbered(...a).map((c) => c.id)
  it('is the side panel from the top: channels, then DMs, the default agent first; no Journal', () => {
    expect(ids(channels, [])).toEqual(['news', 'trips', 'work', 'dm-assistant', 'dm-ana', 'dm-zoe'])
  })
  it('my sections and the starred go first', () => {
    expect(ids(channels, [star('daily'), star('dm-zoe')], [{ id: 1, items: [star('work')] }]).slice(0, 3)).toEqual(['work', 'dm-zoe', 'news'])
  })
  it('DM agents moved to the top go first', () => {
    expect(ids(channels, [], [], [-2, 0, -1]).slice(0, 4)).toEqual(['dm-assistant', 'dm-ana', 'dm-zoe', 'news'])
  })
  it('a DM in a section or starred has one number, its first', () => {
    const all = ids(channels, [star('dm-zoe')], [{ id: 1, items: [star('dm-ana'), star('dm-zoe')] }])
    expect(all).toEqual(['dm-ana', 'dm-zoe', 'news', 'trips', 'work', 'dm-assistant'])
  })
  it('stops at nine', () => {
    expect(ids(Array.from({ length: 12 }, (_, i) => ch(`c${i}`)), [])).toHaveLength(9)
  })
})

describe('the keys', () => {
  const both = { ctrlKey: true, altKey: true }
  const down = (key: string, more = {}) => fireEvent.keyDown(document.body, { key, ...both, ...more })
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 30, top: 10, bottom: 40, left: 0, right: 200 } as DOMRect)
    render(
      <>
        {channels.map((c) => <a key={c.id} data-go={c.id === 'daily' ? 'j' : undefined} data-go-channel={c.id} />)}
        <QuickSwitcher channels={channels} stars={[]} sections={[]} notes={[]} runner />
      </>,
    )
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  it('go to the channel or DM, by the key itself too', () => {
    expect(down('2')).toBe(false)
    expect(router.navigate).toHaveBeenLastCalledWith({ to: '/channels/$channel/{-$thread}', params: { channel: 'trips', thread: undefined } })
    expect(down('¢', { code: 'Digit4' })).toBe(false)
    expect(router.navigate).toHaveBeenLastCalledWith({ to: '/dms/$agent/{-$thread}', params: { agent: 'nocha', thread: undefined } })
  })
  it('leaves a number no channel has, 0, and one with Shift', () => {
    expect(down('9')).toBe(true)
    expect(down('0')).toBe(true)
    expect(down('1', { shiftKey: true })).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })
  it('held, each row shows its own', () => {
    down('Alt')
    act(() => vi.advanceTimersByTime(200))
    const shown = [...document.querySelectorAll('[data-key-hints] > kbd')].map((k) => k.textContent)
    expect(shown).toEqual(['j', '6', '4', '5', '1', '2', '3'])
  })
})
