import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { CheckCheck, CircleDot, Loader2, Maximize2, MessagesSquare, SquarePen } from 'lucide-react'
import { useState } from 'react'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { InboxMarkAll, InboxRowBody, InboxRowMark, inboxIcon, inboxRow } from '#/components/InboxRow'
import { ListWithThread } from '#/components/ListWithThread'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { SmallTabs } from '#/components/SmallTabs'
import { getThread, getThreads } from '#/functions/threads'
import type { ThreadSummary } from '#/functions/threads'
import { useLongPress } from '#/hooks/use-long-press'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, threadUnreadNow, useOutbox } from '#/lib/outbox'
import { openOverlay } from '#/lib/overlay'
import { cn } from '#/lib/utils'
import { postId } from '#/lib/channel-route'
import { agentOfDm } from '#/lib/dm'
import { threadsLink } from '#/lib/channel-link'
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
    <ListWithThread open={open} thread={thread} name="Threads & DMs" listHref={router.buildLocation({ ...threadsLink(), search: { show } }).href}>
      <PaneHeader title="Threads & DMs" icon={<MessagesSquare />}>
        {unread.length > 0 && (
          <InboxMarkAll onClick={markAll} />
        )}
      </PaneHeader>
      <div className="page-column pb-[30vh]">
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
    </ListWithThread>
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
      { label: 'Open', icon: <Maximize2 />, onSelect: show },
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
        className={cn(inboxRow, 'select-none [-webkit-touch-callout:none] data-[menu]:bg-accent/50 data-[pressed]:bg-muted/80')}
      >
        <InboxRowBody
          icon={<IconTile icon={t.channel.icon} size="sm" seed={t.channel.id} className={cn(inboxIcon, dm && 'rounded-full')} />}
          title={dm ? named(t.channel.name) : <>{named(t.channel.name)} <span className="font-normal text-muted-foreground">·</span> {t.title}</>}
          // In a DM it's the agent, unless it's me.
          text={`${!dm || t.last.mine ? `${t.last.mine ? 'You' : t.last.who}: ` : ''}${t.last.text}`}
          meta={
            <>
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
            </>
          }
          time={t.time}
          isNew={isNew}
        />
      </Link>
      {/* One with only my replies is never unread. */}
      {(isNew || t.answered) && <InboxRowMark isNew={isNew} onMark={(read) => void mark(read)} />}
      <MessageSheet model={model} open={menu === 'sheet'} onClose={() => setMenu(null)} />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => {}} />}
    </div>
  )
}
