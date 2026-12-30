import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { DraftsMark } from '#/components/DraftsMark'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { InboxMarkAll, InboxRowBody, InboxRowMark, inboxIcon, inboxRow, markAction } from '#/components/InboxRow'
import { ListWithThread } from '#/components/ListWithThread'
import type { MenuModel } from '#/components/MessageMenu'
import { RowMenu } from '#/components/RowMenu'
import { usePostMenu } from '#/components/post-menu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { ThreadMark } from '#/components/ThreadMark'
import { ThreadsDmsMark } from '#/components/ThreadsDmsMark'
import { SmallTabs } from '#/components/SmallTabs'
import { getThread, getThreads } from '#/functions/threads'
import type { ThreadSummary } from '#/functions/threads'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, threadUnreadNow, useOutbox } from '#/lib/outbox'
import { openOverlay } from '#/lib/overlay'
import { cn } from '#/lib/utils'
import { postId } from '#/lib/channel-route'
import { agentOfDm, NOCHA_ICON } from '#/lib/dm'
import { threadsLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Threads & DMs: every conversation with an agent, by day as Reminders, new answers bold with a dot. A DM's reads as a
// chat: who it's with, then the latest words; a thread's by its channel and post. New answers count
// here (the sidebar's row; a DM's agent has a dot too), not in their channel or Catch up, which are for posts.
// A row opens the thread (/threads/<post id>: the whole screen on a phone, a pane on the right when
// wide), which marks it read. Without opening it: its button marks it read or unread, and a
// long-press (or a right-click) has the menu of any post in a list (components/post-menu.tsx).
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
const SHOWN = { all: 'All', dms: <span><span aria-hidden className="opacity-60">@</span>DMs</span>, threads: <><ThreadMark aria-hidden className="size-3.5" />Threads</> }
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
      <PaneHeader title="Threads & DMs" icon={<ThreadsDmsMark />}>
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
  const menu = usePostMenu()(t.postId, named(t.channel.name))
  const model: MenuModel = {
    ...menu,
    title: t.title,
    subtitle: `${named(t.channel.name)} · ${t.when}`,
    // One with only my replies is never unread.
    actions: [...(isNew || t.answered ? [markAction(isNew, (read) => void mark(read))] : []), ...menu.actions],
  }

  return (
    <div className="relative">
      <RowMenu<HTMLAnchorElement> model={model}>
      {(ref, menuOpen) => (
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
        data-menu={menuOpen ? '' : undefined}
        className={inboxRow}
      >
        <InboxRowBody
          icon={<IconTile icon={t.channel.icon} size="sm" seed={t.channel.id} className={cn(inboxIcon, dm && t.channel.icon !== NOCHA_ICON && 'rounded-full')} />}
          title={dm ? named(t.channel.name) : <>{named(t.channel.name)} <span className="font-normal text-muted-foreground">·</span> {t.title}</>}
          // In a DM it's the agent, unless it's me.
          text={`${!dm || t.last.mine ? `${t.last.mine ? 'You' : t.last.who}: ` : ''}${t.last.text}`}
          meta={
            <>
              <span className="truncate">{dm ? t.title : `${t.replies} ${t.replies === 1 ? 'reply' : 'replies'}`}</span>
              {t.hasDraft && (
                <span className="inline-flex shrink-0 items-center gap-1">
                  · <DraftsMark className="size-3" /> Draft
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
      )}
      </RowMenu>
      {(isNew || t.answered) && <InboxRowMark isNew={isNew} onMark={(read) => void mark(read)} />}
    </div>
  )
}
