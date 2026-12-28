import { Link, createFileRoute, useLoaderData, useRouter } from '@tanstack/react-router'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getEarlier } from '#/functions/catch-up'
import type { EarlierPost } from '#/functions/catch-up'
import { useChannelNamed } from '#/hooks/use-channel-named'
import { channelLink } from '#/lib/channel-link'
import { withNews } from '#/lib/channel-news'
import { useOutbox } from '#/lib/outbox'
import { openThread } from '#/lib/overlay'

// Catch up's Earlier: posts already read, from every channel that isn't muted, newest first, for 30
// days (server/catch-up.server.ts). Catch up comes here when its cards run out, or there are none; its
// ⟲ button too. A row opens the post, with its thread.
export const Route = createFileRoute('/catch-up_/earlier')({
  loader: () => getEarlier(),
  head: () => ({ meta: [{ title: 'Catch up: earlier · Nocha' }] }),
  component: EarlierPage,
})

function EarlierPage() {
  const { items, today } = Route.useLoaderData()
  const channels = useLoaderData({ from: '__root__', select: (d) => d.channels })
  const news = withNews(channels, useOutbox())
  return (
    <div>
      <PaneHeader title="Earlier" icon={<IconTile icon="⚡" size="sm" />}>
        {news > 0 ? (
          <Button asChild variant="ghost" size="sm" className="text-unread">
            <Link to="/catch-up">
              {news} {news === 1 ? 'channel' : 'channels'} with new posts
            </Link>
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">Nothing new</span>
        )}
      </PaneHeader>
      <div className="pb-[30vh]">
        {items.length === 0 && <Empty>Nothing read in the last 30 days. Posts you’ve read, from all your channels, show up here.</Empty>}
        <DayList items={items} today={today} row={(p) => <Row key={p.id} post={p} />} />
      </div>
    </div>
  )
}

function Row({ post }: { post: EarlierPost }) {
  const router = useRouter()
  const named = useChannelNamed()
  return (
    <Link
      {...channelLink(post.channel.name, post.id)}
      onClick={(e) => {
        // A new tab or window is the browser's.
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        // As from a card: its ‹ comes back here, and posts I kept unread in that channel stay so.
        openThread(router, post.channel.name, post.id, 'catch-up')
      }}
      className="flex items-start gap-3 px-4 py-3 hover:bg-accent/50"
    >
      <IconTile icon={post.channel.icon} size="sm" seed={post.channel.id} className="mt-0.5 size-8" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 leading-snug">{post.title}</span>
        <span className="truncate text-xs text-muted-foreground">{named(post.channel.name)}</span>
      </span>
      <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{post.time}</span>
    </Link>
  )
}
