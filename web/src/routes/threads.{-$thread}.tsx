import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { CheckCheck, CircleDot, ExternalLink, Loader2, SquarePen } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { PaneTopLine } from '#/components/PaneTop'
import { SmallTabs } from '#/components/SmallTabs'
import { ThreadView } from '#/components/Thread'
import { Button } from '#/components/ui/button'
import { getThread, getThreads } from '#/functions/threads'
import type { ThreadSummary } from '#/functions/threads'
import { useLongPress } from '#/hooks/use-long-press'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, threadUnreadNow, useOutbox } from '#/lib/outbox'
import { closeOverlay, openOverlay } from '#/lib/overlay'
import { leavingBy } from '#/lib/page-transition'
import { reset } from '#/lib/swipe'
import { cn } from '#/lib/utils'
import { postId } from '#/lib/channel-route'
import { agentOfDm } from '#/lib/dm'
import { channelLink, threadsLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Threads & DMs: every conversation with an agent, by day as Reminders, new answers bold with a dot. A DM's reads as a
// chat: who it's with, then the latest words; a thread's by its channel and post. New answers count
// here (the sidebar's row; a DM's agent has a dot too), not in their channel or Catch up, which are for posts.
// A row opens the thread (/threads/<post id>: the whole screen on a phone, a pane on the right when
// wide), which marks it read. Without opening it: its button marks it read or unread, and a
// long-press (or a right-click) marks it read or unread.
// The tabs on top (?show=dms, ?show=threads) leave one kind; Mark all read then marks only those.
export const Route = createFileRoute('/threads/{-$thread}')({
  validateSearch: (s: Record<string, unknown>): { show?: Show } => (s.show === 'dms' || s.show === 'threads' ? { show: s.show } : {}),
  loader: async ({ params }) => {
    const id = postId(params.thread)
    const [list, thread] = await Promise.all([getThreads(), id ? getThread({ data: id }) : Promise.resolve(null)])
    return { ...list, thread }
  },
  head: () => ({ meta: [{ title: 'Threads & DMs · Nocha' }] }),
  component: ThreadsPage,
})

type Show = 'dms' | 'threads'
const SHOWN = { all: 'All', dms: 'DMs', threads: 'Threads' }
const NONE = { all: 'Nothing yet. Write to an agent, or reply to a post, to start one.', dms: 'No DMs yet. Write to an agent, under DM agents on Home.', threads: 'No threads yet. Reply to a post to start one.' }
const isDm = (t: ThreadSummary) => agentOfDm(t.channel.id) !== null

function ThreadsPage() {
  const queued = useOutbox()
  const router = useRouter()
  const { thread, today } = Route.useLoaderData()
  const { show } = Route.useSearch()
  const selected = postId(Route.useParams().thread)
  const open = !!selected
  // Back to the list as it was (lib/overlay.ts). by: the ‹ arrow, or a swipe, which has moved the page.
  const close = (by: 'arrow' | 'swipe' = 'arrow') => {
    leavingBy(by)
    closeOverlay(router, router.buildLocation({ ...threadsLink(), search: { show } }).href)
  }
  const threadBox = useRef<HTMLDivElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  useSwipeToClose(threadBox, () => close('swipe'), { under: () => listBox.current, key: thread?.post.id })
  useLayoutEffect(() => reset(listBox.current), [open])
  const every = Route.useLoaderData().threads.map((t) => ({ ...t, unread: threadUnreadNow(t.postId, t.unread, queued) }))
  const threads = show ? every.filter((t) => isDm(t) === (show === 'dms')) : every
  const unread = threads.filter((t) => t.unread > 0)

  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  const markAll = async () => {
    try {
      const sent = show
        ? await Promise.all(unread.map((t) => enqueue({ kind: 'thread-read', postId: t.postId, read: true })))
        : [await enqueue({ kind: 'threads-read' })]
      if (sent.includes('queued')) savedOffline('Threads marked read on this device')
    } catch (e) {
      failed(e, "Couldn't mark the threads read")
    }
  }

  return (
    // Wide: the thread is a column of its own, its header level with the page's (components/PaneTop.tsx).
    <div
      className={cn(
        open &&
          'relative lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)] lg:grid-rows-[minmax(0,1fr)]',
      )}
    >
      <div ref={listBox} className={cn(open && 'max-lg:hidden split-scroll lg:h-full lg:overflow-y-auto')}>
        <PaneHeader title="Threads & DMs" icon={<IconTile icon="💬" size="sm" />}>
          {unread.length > 0 && (
            <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={markAll}>
              Mark all read
            </Button>
          )}
        </PaneHeader>
        <div className="pb-[30vh]">
          {every.length > 0 && (
            <div className="flex px-4 pt-3">
              <SmallTabs
                label="Show"
                tabs={SHOWN}
                value={show ?? 'all'}
                onPick={(t) => void router.navigate({ to: '.', search: (s) => ({ ...s, show: t === 'all' ? undefined : t }), state: true, replace: true })}
              />
            </div>
          )}
          {threads.length === 0 && <Empty>{NONE[show ?? 'all']}</Empty>}
          <DayList items={threads} today={today} row={(t) => <ThreadRow key={t.postId} t={t} selected={t.postId === selected} open={open} />} />
        </div>
      </div>
      {open && <PaneTopLine top="var(--pane-header)" />}
      {open &&
        (thread ? (
          <div ref={threadBox} data-swipe-close className="split-scroll lg:col-start-2 lg:h-full lg:overflow-y-auto lg:border-l">
            <ThreadView
              key={thread.post.id}
              data={thread}
              onClose={() => close()}
              onChannel={() =>
                void router.navigate({
                  ...channelLink(thread.channel.name),
                  search: { at: thread.post.id },
                  hash: `m${thread.post.id}`,
                })
              }
              back={{ label: 'Threads & DMs', go: () => close(), phoneOnly: true }}
            />
          </div>
        ) : (
          <Empty>
            That post is gone.{' '}
            <button type="button" className="text-primary hover:underline" onClick={() => close()}>
              Back
            </button>
          </Empty>
        ))}
    </div>
  )
}

function ThreadRow({ t, selected, open }: { t: ThreadSummary; selected: boolean; open: boolean }) {
  const named = useChannelNamed()
  const router = useRouter()
  const isNew = t.unread > 0
  const dm = isDm(t)
  const { show: tab } = Route.useSearch()
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))
  const to = { ...threadsLink(t.postId), search: { show: tab } }
  // Over this page, in place of a thread already open, so one Back closes it (lib/overlay.ts).
  const show = () => openOverlay(router, router.buildLocation(to).href, { open })

  // Through the outbox, as Mark all read.
  const mark = async (read: boolean) => {
    try {
      if ((await enqueue({ kind: 'thread-read', postId: t.postId, read })) === 'queued')
        savedOffline(read ? 'Marked read on this device' : 'Marked unread on this device')
    } catch (e) {
      failed(e, "Couldn't update the thread")
    }
  }
  const model: MenuModel = {
    title: t.title,
    subtitle: `${named(t.channel.name)} · ${t.when}`,
    actions: [
      ...(isNew
        ? [{ label: 'Mark read', icon: <CheckCheck />, onSelect: () => void mark(true) }]
        : t.answered
          ? [{ label: 'Mark unread', icon: <CircleDot />, onSelect: () => void mark(false) }]
          : []),
      { label: 'Open', icon: <ExternalLink />, onSelect: show },
    ],
    remind: null,
  }

  return (
    <div className="relative">
      <Link
        ref={ref}
        {...to}
        onClick={(e) => {
          // A new tab or window is the browser's.
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          show()
        }}
        aria-current={selected ? 'true' : undefined}
        data-menu={menu ? '' : undefined}
        className="flex min-h-[4.25rem] items-start gap-3 px-4 py-3 transition-colors select-none [-webkit-touch-callout:none] hover:bg-accent/50 data-[menu]:bg-accent/50 data-[pressed]:bg-muted/80 aria-[current]:bg-muted"
      >
        <IconTile icon={t.channel.icon} size="sm" seed={t.channel.id} className={cn('mt-0.5 size-8', dm && 'rounded-full')} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn('line-clamp-2 leading-snug', isNew ? 'font-semibold' : 'text-muted-foreground')}>
            {dm ? named(t.channel.name) : <>{named(t.channel.name)} <span className="font-normal text-muted-foreground">·</span> {t.title}</>}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {/* In a DM it's the agent, unless it's me. */}
            {(!dm || t.last.mine) && `${t.last.mine ? 'You' : t.last.who}: `}
            {t.last.text}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="truncate">{dm ? t.title : `${t.replies} ${t.replies === 1 ? 'reply' : 'replies'}`}</span>
            {t.hasDraft && (
              <span className="inline-flex shrink-0 items-center gap-1">
                · <SquarePen className="size-3" /> Draft
              </span>
            )}
            {t.answering && (
              <span className="inline-flex shrink-0 items-center gap-1">
                · <Loader2 className="size-3 animate-spin" /> {t.answering.state === 'queued' ? 'waiting…' : 'answering…'}
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-muted-foreground tabular-nums">
          {isNew && <span aria-label="New" className="size-2 rounded-full bg-unread" />}
          {t.time}
        </span>
      </Link>
      {/* Beside the link, not in it: it doesn't open the thread. One with only my replies is never unread. */}
      {(isNew || t.answered) && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={isNew ? 'Mark read' : 'Mark unread'}
          title={isNew ? 'Mark read' : 'Mark unread'}
          className="absolute right-2 bottom-1 text-muted-foreground"
          onClick={() => void mark(isNew)}
        >
          {isNew ? <CheckCheck /> : <CircleDot />}
        </Button>
      )}
      <MessageSheet model={model} open={menu === 'sheet'} onClose={() => setMenu(null)} />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => {}} />}
    </div>
  )
}
