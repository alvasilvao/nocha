import { Link, createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { Empty } from '#/components/PaneHeader'
import { findMessage } from '#/functions/messages'
import { channelLink } from '#/lib/channel-link'

// /messages/<id>: a message wherever it is now (links from to-dos in notes). A message a job replaced
// with a newer version leads to that version; a reply, to its thread. ?b=<line> (a quote's link back:
// ^ and a block id, or a heading) lands on that line in the post: #m<id>/<line> (components/ChannelRoute.tsx).
export const Route = createFileRoute('/messages/$id')({
  validateSearch: (s: Record<string, unknown>): { b?: string } => (typeof s.b === 'string' && s.b ? { b: s.b } : {}),
  beforeLoad: async ({ params, search, location }) => {
    const hit = /^\d+$/.test(params.id) ? await findMessage({ data: Number(params.id) }) : null
    if (!hit) throw notFound()
    throw redirect({
      ...channelLink(hit.channel, hit.thread ? hit.thread : undefined),
      // A reply opens its thread, at it; a post, the channel at it (?at loads back to it, #m scrolls).
      search: hit.thread ? {} : { at: hit.id },
      hash: `m${hit.id}${search.b ? '/' + encodeURIComponent(search.b) : ''}`,
      // The page it was opened from, which a thread's ‹ goes back to (lib/overlay.ts).
      state: { from: location.state.from },
      replace: true,
    })
  },
  notFoundComponent: () => (
    <Empty>
      That message is gone.{' '}
      <Link to="/todo" className="text-primary underline-offset-4 hover:underline">
        Back to To-do
      </Link>
    </Empty>
  ),
})
