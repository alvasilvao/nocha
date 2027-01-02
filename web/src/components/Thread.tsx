// The thread: the post and its replies as one line of messages, the reply box with 🎤 (threads/ReplyBox.tsx).
// On the post in its channel: threads/ThreadFooter.tsx, and the 💬 on each `### item`
// (threads/use-item-reply-buttons.ts).
// Phone: the thread is the whole screen; wide: a pane right of the channel (ChannelRoute.tsx) or of the
// Threads page (threads.tsx).
// Data: functions/threads.ts.
import { HomeButton } from '#/components/HomeButton'
import { ConnectionStatus } from '#/components/ConnectionStatus'
import { Link, useRouter } from '@tanstack/react-router'
import { ChevronLeft, MailOpen, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { MessageItem } from '#/components/MessageItem'
import { MessageDays } from '#/components/messages/MessageDays'
import { usePostMenu } from '#/components/post-menu'
import { MoreButton, OpenMenu } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import { ThreadMark } from '#/components/ThreadMark'
import { ReplyHint } from '#/components/threads/ReplyHint'
import { ReplyBox } from '#/components/threads/ReplyBox'
import { Answering, answererOf } from '#/components/threads/ThreadFooter'
import { quoteKey } from '#/components/threads/open-thread'
import { useArrival } from '#/components/threads/use-arrival'
import { Button } from '#/components/ui/button'
import { channelHref, channelLink } from '#/lib/channel-link'
import { channelWords } from '#/lib/channel-named'
import type { ThreadPage } from '#/functions/threads'
import { aside } from '#/lib/server-fetch'
import { acceptPlan, retryAnswer, setThreadRead, stopAnswer, threadShown } from '#/functions/threads'
import { useAssistant, useDmWith } from '#/hooks/use-assistant'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { backgroundFailed, failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { threadNoteOf } from '#/lib/thread-note'
import { cn } from '#/lib/utils'
import { shortWhen } from '#/lib/dates'

/** "✎ Post updated 08:20" between replies, where the post got a new version (the job ran again). */
function PostUpdated({ at }: { at: number }) {
  return (
    <div className="px-4 py-1.5 text-center text-xs text-muted-foreground md:px-5">
      ✎ Post updated {shortWhen(at)}
    </div>
  )
}

/**
 * The header links to the post in its channel.
 * `back`, when it was opened from elsewhere, is a ‹ to there: on every screen, or
 * with `phoneOnly` where that page isn't beside it (the Threads page).
 */
export function ThreadView({
  data,
  onClose,
  back,
  reveal,
}: {
  data: ThreadPage
  onClose: () => void
  back?: { label: string; go: (by: 'arrow') => void; phoneOnly?: boolean }
  /** The message to land on, and the line in it (threads/use-arrival.ts). */
  reveal?: string
}) {
  const router = useRouter()
  const { post, replies, channel } = data
  const dm = useDmWith(channel.id)
  const fallback = useAssistant()
  const assistant = (dm ?? fallback).label
  const where = channelWords(channel.name, dm?.label)
  const [newAfter] = useState(data.lastReadId)
  const end = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const lastId = replies.at(-1)?.id ?? 0
  const [openItem] = useState(() => {
    if (typeof window === 'undefined') return null
    const q = sessionStorage.getItem(quoteKey(post.id))
    return q ? q.trim() : null
  })

  useNoteOpened(post.id)
  // On screen: a reminder about the post is read (not in its loader: that runs for preloads too).
  useEffect(() => void threadShown({ data: post.id, fetch: aside }).catch(() => {}), [post.id])

  // Read as it's seen: on arrival and as answers come in. What was read on arrival counts as seen, so
  // marking it unread from beside it (its DM, the Threads list) isn't undone here.
  const marked = useRef(data.lastReadId)
  useEffect(() => {
    if (lastId > data.lastReadId && lastId > marked.current) {
      marked.current = lastId
      setThreadRead({ data: { postId: post.id, lastReadId: lastId }, fetch: aside }).then(() => router.invalidate(), backgroundFailed)
    }
  }, [lastId, data.lastReadId, post.id, router])

  /** From that reply on; without one, as Mark unread in the Threads list. */
  const markUnreadFrom = async (replyId?: number) => {
    // What's here now counts as seen by this visit, so staying on it doesn't mark it read again.
    marked.current = Math.max(lastId, marked.current)
    try {
      if ((await enqueue({ kind: 'thread-read', postId: post.id, read: false, ...(replyId !== undefined && { from: replyId }) })) === 'queued')
        savedOffline('Marked unread on this device')
      else toast('Thread marked unread')
    } catch (e) {
      failed(e, "Couldn't mark it unread")
    }
  }
  // Only answers can be unread, not my own replies: offered up to the last one.
  const lastAnswer = Math.max(0, ...replies.filter((r) => r.author !== 'me').map((r) => r.id))

  // The thread's ⋯: what its row has in the Threads list, with the thread's own address.
  const [menu, setMenu] = useState<MenuAt>(null)
  const postMenu = usePostMenu()(post.id, where, post.reminder?.dueAt ?? null, channelHref(channel.name, post.id))
  const model = {
    ...postMenu,
    title: data.title,
    subtitle: where,
    actions: [...(lastAnswer ? [{ label: 'Mark unread', icon: <MailOpen />, onSelect: () => void markUnreadFrom() }] : []), ...postMenu.actions],
  }

  useArrival({ replies, newAfter, openItem, reveal, top, end })

  const stop = async (replyId: number) => {
    await stopAnswer({ data: replyId })
    router.invalidate()
  }
  const retry = async (replyId: number) => {
    try {
      await retryAnswer({ data: replyId })
    } catch (e) {
      failed(e)
    }
    router.invalidate()
  }

  const [creating, setCreating] = useState(false)
  const createFromPlan = async (plan: number) => {
    if (creating) return
    setCreating(true)
    try {
      await acceptPlan({ data: { postId: post.id, plan } })
    } catch (e) {
      failed(e)
    }
    await router.invalidate()
    setCreating(false)
  }

  // Where the post's new version goes among the replies (it's newer than some of them).
  const updatedBefore = replies.findIndex((r) => r.createdAt > post.createdAt)
  const showUpdated = replies.length > 0 && updatedBefore > 0

  return (
    <div className="flex min-h-[var(--chat-height,100dvh)] flex-col lg:min-h-full">
      <header className="sticky top-0 z-20 flex h-(--pane-header) items-center gap-2 border-b bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md md:px-5">
        <HomeButton />
        {back ? (
          <button
            type="button"
            onClick={() => back.go('arrow')}
            aria-label={`Back to ${back.label}`}
            className={cn(
              '-ml-1.5 flex h-8 max-w-[40%] shrink-0 items-center rounded-md pr-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground',
              back.phoneOnly && 'lg:hidden',
            )}
          >
            <ChevronLeft className="size-5" />
            <span className="truncate">{back.label}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Back to ${where}`}
            className="-ml-1 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}
        <ConnectionStatus place="header" />
        <h2 className="flex min-w-0 items-baseline gap-2 truncate text-lg font-title">
          <ThreadMark aria-hidden className="size-5 shrink-0 self-center text-muted-foreground" />
          <span className="max-sm:sr-only">Thread</span>
          <Link
            {...channelLink(channel.name)}
            search={{ at: post.id }}
            hash={`m${post.id}`}
            title={`Show ${where}`}
            className="truncate rounded-md bg-accent px-2 py-1 text-sm font-medium hover:underline"
          >
            {where}
          </Link>
        </h2>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <MoreButton name="this thread" onOpen={setMenu} />
          <OpenMenu model={model} at={menu} onClose={() => setMenu(null)} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close thread"
            className="hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground lg:grid"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 py-2">
        {/* The post, then its replies, as in a channel: days, and one byline for posts close together. */}
        <MessageDays messages={[post, ...replies]} breakAt={showUpdated ? replies[updatedBefore].id : undefined}>
          {(m, place) => {
            if (m.id === post.id)
              return (
                <div ref={top} className="scroll-mt-[calc(var(--pane-header)+3rem)]">
                  <MessageItem m={post} place={place} inThread />
                </div>
              )
            const r = m as ThreadPage['replies'][number]
            return (
              <>
                {showUpdated && r.id === replies[updatedBefore].id && <PostUpdated at={post.createdAt} />}
                <MessageItem
                  m={r}
                  place={place}
                  actions={
                    r.id <= lastAnswer
                      ? [{ label: 'Mark unread from here', icon: <MailOpen />, onSelect: () => void markUnreadFrom(r.id) }]
                      : undefined
                  }
                />
                {r.id === data.plan && (
                  <div className="px-4 pb-1 pl-[3.75rem] md:px-5 md:pl-[4rem]">
                    <Button size="sm" disabled={creating} onClick={() => void createFromPlan(r.id)}>
                      {creating ? (data.planAction?.startsWith('Create') ? 'Creating…' : 'Working…') : data.planAction}
                    </Button>
                  </div>
                )}
                {r.failedReply !== null && !data.answering && (
                  <div className="px-4 pb-1 pl-[3.75rem] md:px-5 md:pl-[4rem]">
                    <Button size="sm" variant="outline" onClick={() => retry(r.failedReply!)}>
                      Try again
                    </Button>
                  </div>
                )}
              </>
            )
          }}
        </MessageDays>
        {replies.length === 0 && !data.answering && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground md:px-5">
            <ReplyHint thread={data} />
          </p>
        )}
        {data.unanswered !== null && (
          <div className="flex items-center gap-2 px-4 py-2 pl-[3.75rem] text-sm text-muted-foreground md:px-5 md:pl-[4rem]">
            Not answered.
            <Button size="sm" variant="outline" onClick={() => retry(data.unanswered!)}>
              Try again
            </Button>
          </div>
        )}
        {data.answering && (
          <div className="px-4 py-2 pl-[3.75rem] text-sm text-muted-foreground md:px-5 md:pl-[4rem]">
            <div className="flex items-center gap-2">
              <Answering run={data.answering} who={answererOf(post, assistant)} />
              <Button size="sm" variant="ghost" className="h-7" onClick={() => stop(data.answering!.replyId)}>
                <Square className="size-3 fill-current" /> Stop
              </Button>
            </div>
            {data.answering.steps.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs">
                {data.answering.steps.map((s, i) => (
                  <li key={i} className="truncate">
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {/* Scrolled to, it stops above the reply box, not behind it. */}
        <div ref={end} className="scroll-mb-[calc(env(safe-area-inset-bottom)+4.75rem)]" />
      </div>

      {data.canReply && (
        <ReplyBox postId={post.id} noteId={threadNoteOf(post)} draft={data.draft} agents={data.mentionable} onSent={() => setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 100)} />
      )}
    </div>
  )
}
