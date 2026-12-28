import { Link, createFileRoute, useLoaderData, useRouter } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { ChannelIcon } from '#/components/ChannelIcon'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { InboxMarkAll, InboxRowBody, InboxRowMark, inboxIcon, inboxRow, markAction } from '#/components/InboxRow'
import { ListWithThread } from '#/components/ListWithThread'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, hrefActions } from '#/components/RowMenu'
import { Button } from '#/components/ui/button'
import { getCatchUpPosts } from '#/functions/catch-up'
import type { CatchUpPost } from '#/functions/catch-up'
import { getThread } from '#/functions/threads'
import { useChannelNamed } from '#/hooks/use-channel-named'
import { catchUpLink, channelLink } from '#/lib/channel-link'
import { withNews } from '#/lib/channel-news'
import { postId } from '#/lib/channel-route'
import { agentOfDm } from '#/lib/dm'
import { markAll } from '#/lib/mark-all'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, postUnreadNow, unreadNow, useOutbox } from '#/lib/outbox'
import { openOver, openOverlay } from '#/lib/overlay'
import { cn } from '#/lib/utils'

// Catch up's list: the posts of every channel that isn't muted, by day, for 30 days, new ones bold with a dot
// (thread answers are on Threads & DMs; what I snoozed, on Reminders; notes others changed, on New in
// notes). A row opens the post with its thread, beside the list (the whole screen on a phone), and marks
// that post read, no other; its button, or its menu, marks it read or unread without opening it. The button on top goes
// through what's new a channel at a time (catch-up.tsx), which Catch up opens with first.
export const Route = createFileRoute('/catch-up_/all/{-$thread}')({
  loader: async ({ params }) => {
    const id = postId(params.thread)
    const [list, thread] = await Promise.all([getCatchUpPosts(), id ? getThread({ data: id }) : Promise.resolve(null)])
    return { ...list, thread }
  },
  head: () => ({ meta: [{ title: 'Catch up: all posts · Nocha' }] }),
  component: CatchUpPage,
})

function CatchUpPage() {
  const { items, today, thread } = Route.useLoaderData()
  const router = useRouter()
  const selected = postId(Route.useParams().thread)
  const queued = useOutbox()
  const channels = useLoaderData({ from: '__root__', select: (d) => d.channels })
  const news = withNews(channels, queued)

  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  const mark = async (post: CatchUpPost, read: boolean) => {
    const channelId = post.channel.id
    const unread = unreadNow(channelId, channels.find((c) => c.id === channelId)?.unread ?? 0, queued)
    try {
      if ((await enqueue({ kind: 'post-read', postId: post.id, channelId, read, left: Math.max(0, unread + (read ? -1 : 1)) })) === 'queued')
        savedOffline(read ? 'Marked read on this device' : 'Marked unread on this device')
    } catch (e) {
      failed(e, "Couldn't update the post")
    }
  }

  return (
    <ListWithThread open={!!selected} thread={thread} name="Catch up" listHref={router.buildLocation(catchUpLink()).href}>
      <PaneHeader title="Catch up" icon={<IconTile icon="⚡" size="sm" />}>
        {news > 0 && <InboxMarkAll onClick={() => void markAll('posts')} />}
      </PaneHeader>
      <div className="pb-[30vh]">
        {news > 0 && (
          <div className="flex px-4 pt-3">
            <Button asChild variant="outline" size="sm">
              <Link
                to="/catch-up"
                preload={false} // what's new as of the tap
                onClick={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                  e.preventDefault()
                  openOver(router, '/catch-up')
                }}
              >
                Go through {news} {news === 1 ? 'channel' : 'channels'} <ChevronRight />
              </Link>
            </Button>
          </div>
        )}
        {items.length === 0 && <Empty>Nothing in the last 30 days. Posts from all your channels show up here.</Empty>}
        <DayList items={items} today={today} row={(p) => <Row key={p.id} post={p} isNew={postUnreadNow(p, queued)} mark={mark} selected={p.id === selected} open={!!selected} />} />
      </div>
    </ListWithThread>
  )
}

function Row({ post, isNew, mark, selected, open }: { post: CatchUpPost; isNew: boolean; mark: (post: CatchUpPost, read: boolean) => Promise<void>; selected: boolean; open: boolean }) {
  const router = useRouter()
  const named = useChannelNamed()
  const to = catchUpLink(post.id)
  const model: MenuModel = {
    title: post.title,
    subtitle: named(post.channel.name),
    actions: [
      markAction(isNew, (read) => void mark(post, read)),
      { label: agentOfDm(post.channel.id) === null ? 'Open its channel' : 'Open the DM', icon: <ChannelIcon />, onSelect: () => void router.navigate(channelLink(post.channel.name)) },
      // The post's own address, not this list's.
      ...hrefActions(`/messages/${post.id}`),
    ],
    remind: null,
  }
  return (
    <div className="relative">
      <RowMenu<HTMLAnchorElement> model={model}>
      {(ref, menuOpen) => (
      <Link
        ref={ref}
        data-menu={menuOpen ? '' : undefined}
        {...to}
        aria-current={selected ? 'true' : undefined}
        onClick={(e) => {
          if (e.defaultPrevented) return
          if (isNew) void mark(post, true)
          // A new tab or window is the browser's.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          // In place of one already open, so one Back closes it (lib/overlay.ts).
          openOverlay(router, router.buildLocation(to).href, { open })
        }}
        className={inboxRow}
      >
        <InboxRowBody
          icon={<IconTile icon={post.channel.icon} size="sm" seed={post.channel.id} className={cn(inboxIcon, agentOfDm(post.channel.id) !== null && 'rounded-full')} />}
          title={<>{named(post.channel.name)} <span className="font-normal text-muted-foreground">·</span> {post.title}</>}
          text={post.text}
          meta={post.replies > 0 && `${post.replies} ${post.replies === 1 ? 'reply' : 'replies'}`}
          time={post.time}
          isNew={isNew}
        />
      </Link>
      )}
      </RowMenu>
      <InboxRowMark isNew={isNew} onMark={(read) => void mark(post, read)} />
    </div>
  )
}
