// A channel's address, the one place that knows it: /channels/<name>, or for a DM /dms/<agent>, and
// after either /<post id> with that post's thread open. A DM is stored as a channel named dm-<agent>
// (lib/dm.ts). Its agent name is also its id.
import { agentOfDm, dmChannelOf } from '#/lib/dm'

/** The DM channel at /dms/<agent>. */
export const dmChannelAt = (agent: string) => dmChannelOf(agent)

/** The route to a channel or DM by its channel's name, for a <Link {...}> or navigate({...}). */
export function channelLink(name: string, thread?: number | string) {
  const agent = agentOfDm(name)
  const id = thread === undefined ? undefined : String(thread)
  return agent
    ? { to: '/dms/$agent/{-$thread}' as const, params: { agent, thread: id } }
    : { to: '/channels/$channel/{-$thread}' as const, params: { channel: name, thread: id } }
}

/** The same as an address. */
export function channelHref(name: string, thread?: number | string) {
  const agent = agentOfDm(name)
  return (agent ? `/dms/${agent}` : `/channels/${encodeURIComponent(name)}`) + (thread === undefined ? '' : `/${thread}`)
}

/** The Threads page, and the list with a thread open: /threads/<post id>. */
export const threadsLink = (thread?: number) => ({ to: '/threads/{-$thread}' as const, params: { thread: thread === undefined ? undefined : String(thread) } })

/** Catch up's list, and with a post open: /catch-up/all/<post id>. */
export const catchUpLink = (post?: number) => ({ to: '/catch-up/all/{-$thread}' as const, params: { thread: post === undefined ? undefined : String(post) } })

const AT = /^(\/(?:(channels|dms)\/([^/]+)|threads|agents|catch-up\/all))(?:\/(\d+|new))?\/?$/

/** The name of the channel (or DM) open at this path, or null on another page. */
export function channelAt(pathname: string): string | null {
  const m = AT.exec(pathname)
  if (!m?.[3]) return null
  const name = decodeURIComponent(m[3])
  return m[2] === 'dms' ? dmChannelAt(name) : name
}

/** A DM's new thread, not asked yet (components/threads/NewThread.tsx): /dms/<agent>/new; Nocha's also at /agents/new. */
export const NEW_THREAD = 'new'

/** Whether this path has a thread open, over its channel, on Threads, Catch up or Agents. */
export const hasThreadAt = (pathname: string) => AT.exec(pathname)?.[4] !== undefined

/** The path without the thread open over its page; any other path as it is. */
export const withoutThread = (pathname: string) => AT.exec(pathname)?.[1] ?? pathname
