// The thread: the post and its replies as one line of messages, the reply box with 🎤 (threads/ReplyBox.tsx).
// On the post in its channel: threads/ThreadFooter.tsx, and the 💬 on each `### item`
// (threads/use-item-reply-buttons.ts).
// Phone: the thread is the whole screen; wide: a pane right of the channel (ChannelRoute.tsx) or of the
// Threads page (threads.tsx).
// Data: functions/threads.ts.
import { useRouter } from '@tanstack/react-router'
import { ChevronLeft, MailOpen, Square, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { MessageItem } from '#/components/MessageItem'
import { DayDivider } from '#/components/PaneHeader'
import { byDay, continues } from '#/components/messages/days'
import { ReplyBox } from '#/components/threads/ReplyBox'
import { Answering, answererOf, shortTime } from '#/components/threads/ThreadFooter'
import { quoteKey } from '#/components/threads/open-thread'
import { useArrival } from '#/components/threads/use-arrival'
import { Button } from '#/components/ui/button'
import { channelWords } from '#/lib/channel-named'
import { isDay } from '#/lib/dates'
import type { ThreadPage } from '#/functions/threads'
import { aside } from '#/lib/server-fetch'
import { retryAnswer, setThreadRead, stopAnswer, threadShown } from '#/functions/threads'
import { useAssistant, useDmWith } from '#/hooks/use-assistant'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { threadNoteOf } from '#/lib/thread-note'
import { cn } from '#/lib/utils'

/** "✎ Post updated 08:20" between replies, where the post got a new version (the job ran again). */
function PostUpdated({ at }: { at: number }) {
  return (
    <div className="px-4 py-1.5 text-center text-xs text-muted-foreground md:px-5">
      ✎ Post updated {shortTime(at)}
    </div>
  )
}

/**
 * The thread. `onClose` closes it; `onChannel` (the ~channel in the header) shows its channel, else
 * closing does. `back`, when it was opened from elsewhere, is a ‹ to there: on every screen, or
 * with `phoneOnly` where that page isn't beside it (the Threads page).
 */
export function ThreadView({
  data,
  onClose,
  onChannel = onClose,
  back,
  reveal,
}: {
  data: ThreadPage
  onClose: () => void
  onChannel?: () => void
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
      setThreadRead({ data: { postId: post.id, lastReadId: lastId }, fetch: aside }).then(() => router.invalidate())
    }
  }, [lastId, data.lastReadId, post.id, router])

  const markUnreadFrom = async (replyId: number) => {
    // What's here now counts as seen by this visit, so staying on it doesn't mark it read again.
    marked.current = Math.max(lastId, marked.current)
    try {
      if ((await enqueue({ kind: 'thread-read', postId: post.id, read: false, from: replyId })) === 'queued')
        savedOffline('Marked unread on this device')
      else toast('Thread marked unread')
    } catch (e) {
      failed(e, "Couldn't mark it unread")
    }
  }
  // Only answers can be unread, not my own replies: offered up to the last one.
  const lastAnswer = Math.max(0, ...replies.filter((r) => r.author !== 'me').map((r) => r.id))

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

  // Where the post's new version goes among the replies (it's newer than some of them).
  const updatedBefore = replies.findIndex((r) => r.createdAt > post.createdAt)
  const showUpdated = replies.length > 0 && updatedBefore > 0

  // The post, then its replies, as in a channel: days, and one byline for posts close together.
  const days = byDay([post, ...replies])
  // A day's note in the Journal is a page here too, led by its day; the replies stay messages.
  const noteName = channel.id === 'daily' ? post.noteId?.slice(post.noteId.lastIndexOf('/') + 1) : undefined
  const date = noteName && isDay(noteName) ? noteName : undefined
  // A channel's post is an entry as in its feed; in a DM or under a day, a message.
  const feed = !dm && channel.id !== 'daily' ? { fold: false, rule: false } : undefined

  return (
    <div className="flex min-h-dvh flex-col lg:min-h-full">
      <header className="sticky top-0 z-20 flex h-(--pane-header) items-center gap-2 border-b bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md md:px-5">
        {back ? (
          <button
            type="button"
            onClick={() => back.go('arrow')}
            aria-label={`Back to ${back.label}`}
            className={cn(
              '-ml-1.5 flex h-8 shrink-0 items-center rounded-md pr-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground',
              back.phoneOnly && 'lg:hidden',
            )}
          >
            <ChevronLeft className="size-5" />
            {back.label}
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
        <h2 className="flex min-w-0 items-baseline gap-2 truncate text-lg font-title">
          Thread
          {/* The channel it's in: tapping it shows the channel (the thread closes). */}
          <button
            type="button"
            onClick={onChannel}
            title={`Show ${where}`}
            className="truncate text-sm font-normal text-muted-foreground hover:text-foreground hover:underline"
          >
            {where}
          </button>
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread"
          className="ml-auto hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground lg:grid"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="flex-1 py-2">
        {days.map(({ day, messages: ms }) => (
          <section key={day + ms[0].id} className="relative">
            {!(date && ms[0].id === post.id) && <DayDivider day={day} />}
            {ms.map((m, i) => {
              if (m.id === post.id)
                return (
                  <div key={m.id} ref={top} className="scroll-mt-[calc(var(--pane-header)+3rem)]">
                    <MessageItem m={post} inThread feed={feed} page={date ? { title: i === 0 ? day : undefined, date } : undefined} />
                  </div>
                )
              const r = m as ThreadPage['replies'][number]
              const updated = showUpdated && r.id === replies[updatedBefore].id
              return (
                <Fragment key={r.id}>
                  {updated && <PostUpdated at={post.createdAt} />}
                  <MessageItem
                    m={r}
                    compact={!updated && !((date || feed) && ms[i - 1]?.id === post.id) && continues(ms[i - 1], r)}
                    actions={
                      r.id <= lastAnswer
                        ? [{ label: 'Mark unread from here', icon: <MailOpen />, onSelect: () => void markUnreadFrom(r.id) }]
                        : undefined
                    }
                  />
                  {r.failedReply !== null && !data.answering && (
                    <div className="px-4 pb-1 pl-[3.75rem] md:px-5 md:pl-[4rem]">
                      <Button size="sm" variant="outline" onClick={() => retry(r.failedReply!)}>
                        Try again
                      </Button>
                    </div>
                  )}
                </Fragment>
              )
            })}
          </section>
        ))}
        {replies.length === 0 && !data.answering && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground md:px-5">
            {data.botAnswers
              ? post.author === 'me'
                ? `${assistant} will answer here.`
                : `Ask ${post.authorName} about this post. It remembers how it made it.`
              : 'Your notes on this post: nobody answers here.'}
            {data.mentionable.length > 0 && ' Type @ to ask an agent.'}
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
