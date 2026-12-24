import { createFileRoute, notFound } from '@tanstack/react-router'
import { ChannelRoute, NoChannel } from '#/components/ChannelRoute'
import { channelHead, channelSearch, loadChannel } from '#/lib/channel-route'
import { agentOfDm } from '#/lib/dm'

// /channels/<name>/<post id>: that post's thread is open (phone: the whole screen; wide: a pane on the right).
// ?at=<post id>: opened at that post (with #m<id>, which scrolls to it). See lib/channel-route.ts.
export const Route = createFileRoute('/channels/$channel/{-$thread}')({
  validateSearch: channelSearch,
  loaderDeps: ({ search }) => ({ at: search.at }),
  loader: ({ params, location, deps }) => {
    if (agentOfDm(params.channel)) throw notFound() // a DM's address is /dms/<agent>
    return loadChannel(params.channel, params.thread, deps.at, location.hash)
  },
  head: ({ loaderData }) => channelHead(loaderData),
  component: function ChannelPage() {
    return <ChannelRoute {...Route.useLoaderData()} threadId={Route.useParams().thread} />
  },
  notFoundComponent: NoChannel,
})
