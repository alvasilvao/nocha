import { createFileRoute } from '@tanstack/react-router'
import { ChannelRoute, NoChannel } from '#/components/ChannelRoute'
import { dmChannelAt } from '#/lib/channel-link'
import { channelHead, channelSearch, loadChannel } from '#/lib/channel-route'

// /dms/<agent>/<post id>: the DM with an agent, and a thread in it. Otherwise as a channel
// (channels.$channel.{-$thread}.tsx), which is what it's stored as.
export const Route = createFileRoute('/dms/$agent/{-$thread}')({
  validateSearch: channelSearch,
  loaderDeps: ({ search }) => ({ at: search.at }),
  loader: ({ params, location, deps }) => loadChannel(dmChannelAt(params.agent), params.thread, deps.at, location.hash),
  head: ({ loaderData }) => channelHead(loaderData),
  component: function DmPage() {
    return <ChannelRoute {...Route.useLoaderData()} threadId={Route.useParams().thread} />
  },
  notFoundComponent: NoChannel,
})
