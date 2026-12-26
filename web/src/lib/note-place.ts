// Where a note opens, the one place that knows it, for a <Link {...}>: a post in its channel, at it (a
// thread's note, in its thread); any other note, its page.
import { channelLink } from '#/lib/channel-link'
import { noteSlug } from '#/lib/note-links'

export const noteLink = (id: string, post?: { channel: string; id: number; thread: boolean }) =>
  post
    ? { ...channelLink(post.channel, post.thread ? post.id : undefined), search: post.thread ? {} : { at: post.id }, hash: `m${post.id}` }
    : { to: '/notes/$' as const, params: { _splat: noteSlug(id) }, search: {} }
