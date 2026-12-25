// Who works in each channel (its jobs and their agents), for a channel's menu: every channel's at once,
// kept here so the menu opens whole, with nothing arriving under the finger. Asked when the app is quiet
// after it starts (it runs two scripts: server/channel-about.server.ts), and again each time a menu opens.
import { useSyncExternalStore } from 'react'
import { getChannelWorkers } from '#/functions/channel-about'
import type { ChannelWorkers } from '#/functions/channel-about'

let known: Record<string, ChannelWorkers> = {}
const listeners = new Set<() => void>()

/** Asks again. Not answered (offline): what's known stays. */
export function loadChannelWorkers() {
  getChannelWorkers().then(
    (r) => {
      known = r
      for (const l of listeners) l()
    },
    () => {},
  )
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The channel's, or undefined: nobody works there, or not known yet. */
export const useChannelWorkers = (channelId: string): ChannelWorkers | undefined =>
  useSyncExternalStore(subscribe, () => known[channelId], () => undefined)
