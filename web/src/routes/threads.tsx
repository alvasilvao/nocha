import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { CheckCheck, CircleDot, ExternalLink, Loader2, SquarePen } from 'lucide-react'
import { useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getThreads } from '#/functions/threads'
import type { ThreadSummary } from '#/functions/threads'
import { useLongPress } from '#/hooks/use-long-press'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, threadUnreadNow, useOutbox } from '#/lib/outbox'
import { cn } from '#/lib/utils'

// Threads: every conversation with a bot, those with new answers first. New answers
// count here (the sidebar's Threads row), not in their channel or Catch up, which are for posts.
// A row opens the thread, which marks it read; a long-press (or a right-click) marks it read or
// unread without opening it.
export const Route = createFileRoute('/threads')({
  loader: () => getThreads(),
  head: () => ({ meta: [{ title: 'Threads · Nocha' }] }),
  component: ThreadsPage,
})

function ThreadsPage() {
  const queued = useOutbox()
  const threads = Route.useLoaderData().map((t) => ({ ...t, unread: threadUnreadNow(t.postId, t.unread, queued) }))
  const unread = threads.filter((t) => t.unread > 0).length

  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  const markAll = async () => {
    try {
      if ((await enqueue({ kind: 'threads-read' })) === 'queued') savedOffline('Threads marked read on this device')
    } catch (e) {
      failed(e, "Couldn't mark the threads read")
    }
  }

  return (
    <div>
      <PaneHeader title="Threads">
        {unread > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={markAll}>
            Mark all read
          </Button>
        )}
      </PaneHeader>
      <div className="pb-[30vh]">
        {threads.length === 0 && <Empty>No threads yet. Reply to a bot's post to start one.</Empty>}
        <div className="divide-y">
          {threads.map((t) => (
            <ThreadRow key={t.postId} t={t} />
          ))}
        </div>
      </div>
    </div>
  )
}

function ThreadRow({ t }: { t: ThreadSummary }) {
  const router = useRouter()
  const isNew = t.unread > 0
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))
  const to = { to: '/c/$channel', params: { channel: t.channel.name }, search: { thread: t.postId, from: 'threads' } } as const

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
    subtitle: `#${t.channel.name} · ${t.when}`,
    actions: [
      ...(isNew
        ? [{ label: 'Mark read', icon: <CheckCheck />, onSelect: () => void mark(true) }]
        : t.answered
          ? [{ label: 'Mark unread', icon: <CircleDot />, onSelect: () => void mark(false) }]
          : []),
      { label: 'Open', icon: <ExternalLink />, onSelect: () => void router.navigate(to) },
    ],
    remind: null,
  }

  return (
    <div className="relative">
      <Link
        ref={ref}
        {...to}
        data-menu={menu ? '' : undefined}
        className="flex items-start gap-3 px-4 py-3 transition-colors select-none [-webkit-touch-callout:none] hover:bg-muted/50 data-[menu]:bg-muted/50 data-[pressed]:bg-muted/80 md:px-5"
      >
        <IconTile icon={t.channel.icon} size="sm" seed={t.channel.id} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate leading-snug', isNew ? 'font-bold' : 'font-medium')}>{t.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t.when}</span>
          </span>
          <span className={cn('line-clamp-2 text-sm leading-snug', isNew ? 'text-foreground' : 'text-muted-foreground')}>
            <span className="font-semibold">{t.last.who}:</span> {t.last.text}
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            #{t.channel.name} · {t.replies} {t.replies === 1 ? 'reply' : 'replies'}
            {t.hasDraft && (
              <span className="inline-flex items-center gap-1">
                · <SquarePen className="size-3" /> Draft
              </span>
            )}
            {t.answering ? (
              <span className="inline-flex items-center gap-1">
                · <Loader2 className="size-3 animate-spin" /> {t.answering.state === 'queued' ? 'waiting…' : 'answering…'}
              </span>
            ) : (
              isNew && (
                <span className="inline-flex items-center gap-1 font-semibold text-primary">
                  · <span className="size-1.5 rounded-full bg-primary" /> {t.unread} new
                </span>
              )
            )}
          </span>
        </span>
      </Link>
      <MessageSheet model={model} open={menu === 'sheet'} onClose={() => setMenu(null)} />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => {}} />}
    </div>
  )
}
