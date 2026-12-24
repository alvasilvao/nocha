// What a channel's page and a DM's share: its search, its loader and its title
// (routes/channels.$channel.{-$thread}.tsx, routes/dms.$agent.{-$thread}.tsx).
import { notFound, redirect } from '@tanstack/react-router'
import { getChannel } from '#/functions/channels'
import type { ChannelPage } from '#/functions/channels'
import { getThread } from '#/functions/threads'
import { channelLink } from '#/lib/channel-link'

/** A post's id in an address; undefined for anything else. */
export const postId = (v: unknown) => {
  const n = Number(v)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

export const channelSearch = (s: Record<string, unknown>): { at?: number } => {
  const at = postId(s.at)
  return at ? { at } : {}
}

export async function loadChannel(name: string, thread: string | undefined, at: number | undefined, hash: string) {
  const threadId = postId(thread)
  // Opened at a message (from search, To-do, a notification): load back to it, even if it's old.
  // ?at=<id> says which: the server never sees #m<id> (browsers keep the hash to themselves), so
  // on a fresh load (reload, pasted link, the app opening from a notification) only ?at works.
  // #m<id> alone still counts when Nocha is already open. (In a thread, #m<id> is a reply: the
  // channel loads as usual.)
  const from = threadId ? undefined : (at ?? Number(/^m(\d+)$/.exec(hash)?.[1] ?? 0)) || undefined
  const [data, open] = await Promise.all([
    getChannel({ data: { name, from } }),
    threadId ? getThread({ data: threadId }) : Promise.resolve(null),
  ])
  if (!data) throw notFound()
  // The channel's id (e.g. football-highlights): go to its name instead.
  if ('redirectTo' in data) throw redirect({ ...channelLink(data.redirectTo, thread), search: at ? { at } : {}, hash, replace: true })
  return { ...data, thread: open }
}

export const channelHead = (data?: ChannelPage) => ({
  meta: data ? [{ title: `${data.channel.dm?.label ?? (data.channel.id === 'daily' ? 'Journal' : `#${data.channel.name}`)} · Nocha` }] : [],
})
