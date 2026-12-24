// Threads: the footer on a post in its channel (💬 Reply · replies · answering), the 💬 on each
// `### item`, and the thread itself (the post and its replies as one line of messages, the reply box
// with 🎤).
// Phone: the thread is the whole screen; wide: a pane right of the channel (c.$channel.tsx) or of the
// Threads page (threads.tsx).
// Data: functions/threads.ts.
import { useRouter } from '@tanstack/react-router'
import { afterSend } from '#/lib/after-send'
import { keepLocal } from '#/lib/keep-local'
import { openThread } from '#/lib/overlay'
import { ChevronLeft, Loader2, MailOpen, MessageSquare, Square, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { MessageItem, byDay, continues } from '#/components/MessageItem'
import { DayDivider } from '#/components/PaneHeader'
import { Composer } from '#/components/Composer'
import { Button } from '#/components/ui/button'
import type { Message } from '#/functions/messages'
import type { ThreadPage } from '#/functions/threads'
import { postReply, retryAnswer, saveThreadDraft, setThreadRead, stopAnswer, threadShown } from '#/functions/threads'
import type { RunView } from '#/server/answer-runs.server'
import type { ThreadInfo } from '#/server/threads.server'
import { cn } from '#/lib/utils'
import { clock } from '#/lib/dates'
import type { Mentionable } from '#/lib/mentions'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { useAssistant, useDmWith, useOpenDm } from '#/hooks/use-assistant'

// ── In the channel ─────────────────────────────────────────────────────────────────────────

/** A quote waiting for the reply box of a thread (from an item's 💬), by post id. */
const quoteKey = (postId: number) => `nocha:thread-quote:${postId}`
/** A draft reply typed here and not saved in Nocha yet (older Nochas kept every draft here). */
const draftKey = (postId: number) => `nocha:thread-draft:${postId}`

/** Opens a post's thread; with `item` (an item's heading), quoted in the reply box. */
export function useOpenThread(channelName: string, from?: 'catch-up') {
  const router = useRouter()
  return (postId: number, item?: string) => {
    if (item) sessionStorage.setItem(quoteKey(postId), item)
    openThread(router, channelName, postId, from)
  }
}


/** "0:42", ticking. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tabular-nums">{clock(now - since)}</span>
}

/** Who answers on a post: its bot, or for a question of mine in a DM (lib/dm.ts) that DM's agent. */
const answererOf = (m: { author: string; authorName: string }, assistant: string) => (m.author === 'me' ? assistant : m.authorName)

/** "⟳ Assistant is answering… 1:23", and with `lastStep` what it's doing now ("· 🌐 1177.se"). */
function Answering({ run, who, lastStep = false }: { run: RunView; who: string; lastStep?: boolean }) {
  const step = lastStep ? run.steps.at(-1) : undefined
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Loader2 className="size-3.5 shrink-0 animate-spin" />
      {run.state === 'queued' ? (
        <>Waiting for a free slot…</>
      ) : (
        <>
          <span className="shrink-0">
            {run.who ?? who} is {step ? 'working' : 'answering'}… <Elapsed since={run.startedAt} />
          </span>
          {step && <span className="min-w-0 truncate font-normal text-muted-foreground">· {step}</span>}
        </>
      )}
    </span>
  )
}

/**
 * Under a post: 💬 Reply on one the bot answers about, how many replies and how many new, or
 * answering. Any other post takes replies too (long-press → Reply), without the invitation.
 */
export function ThreadFooter({ m, t, onOpen }: { m: Message; t: ThreadInfo; onOpen: () => void }) {
  const assistant = useOpenDm().label
  if (t.replies === 0 && !t.answering && !t.botAnswers) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'mt-1 inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-1.5 -ml-1.5 text-[13px] hover:bg-muted',
        t.unread ? 'font-semibold text-primary' : 'text-muted-foreground',
      )}
    >
      {t.answering ? (
        <Answering run={t.answering} who={answererOf(m, assistant)} lastStep />
      ) : t.replies === 0 ? (
        <>
          <MessageSquare className="size-3.5" /> Reply
        </>
      ) : (
        <>
          <MessageSquare className="size-3.5" />
          {t.replies} {t.replies === 1 ? 'reply' : 'replies'}
          {t.lastAt && <span className="font-normal text-muted-foreground">· {shortTime(t.lastAt)}</span>}
          {t.unread > 0 && (
            <span className="inline-flex items-center gap-1">
              · <span className="size-1.5 rounded-full bg-unread" /> {t.unread} new
            </span>
          )}
        </>
      )}
    </button>
  )
}

const shortTime = (t: number) => {
  const d = new Date(t)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

/**
 * 💬 at the end of each `### item` heading of a post's rendered markdown (inside `root`): a tap opens
 * the thread with that item quoted. Added to the server-rendered HTML after it's in the page.
 */
export function useItemReplyButtons(root: React.RefObject<HTMLElement | null>, html: string, onReply: ((item: string) => void) | null) {
  const cb = useRef(onReply)
  cb.current = onReply
  useEffect(() => {
    const md = root.current?.querySelector('.md')
    if (!md || !onReply) return
    const added: HTMLElement[] = []
    md.querySelectorAll(':scope > h3').forEach((h) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'item-reply'
      b.title = 'Ask about this'
      b.setAttribute('aria-label', `Ask about ${h.textContent ?? 'this'}`)
      b.textContent = '💬'
      b.dataset.item = h.textContent?.trim() ?? ''
      h.append(b)
      added.push(b)
    })
    const onClick = (e: Event) => {
      const b = (e.target as Element).closest<HTMLElement>('.item-reply')
      if (!b) return
      e.preventDefault()
      e.stopPropagation()
      cb.current?.(b.dataset.item ?? '')
    }
    md.addEventListener('click', onClick)
    return () => {
      md.removeEventListener('click', onClick)
      added.forEach((b) => b.remove())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run when the HTML or the ability to reply changes
  }, [root, html, !!onReply])
}

// ── The thread ─────────────────────────────────────────────────────────────────────────────

/** How long after the last keystroke the draft is saved in Nocha. */
const DRAFT_SAVE_MS = 800

function ReplyBox({
  postId,
  noteId,
  draft,
  agents,
  onSent,
}: {
  postId: number
  noteId: string
  draft: string | null
  agents: Mentionable[]
  onSent: () => void
}) {
  const router = useRouter()
  const ta = useRef<HTMLTextAreaElement>(null)
  // The draft is kept in Nocha, so every device has it (Drafts in the sidebar). What's typed and
  // not saved there yet waits in this browser (localStorage: iOS suspending the app, no connection)
  // and goes to Nocha the next time this box opens. `saved` is what Nocha has.
  const saved = useRef(draft ?? '')
  const [text, setTextState] = useState(() =>
    typeof window === 'undefined' ? (draft ?? '') : (localStorage.getItem(draftKey(postId)) ?? draft ?? ''),
  )
  const textRef = useRef(text)
  textRef.current = text
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Saves run one after another, so an older text never lands after a newer one.
  const saving = useRef<Promise<void>>(Promise.resolve())

  // While a reply goes out, what's in the box waits in this browser: a draft saved now would hold the reply too.
  const sendingRef = useRef(false)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (sendingRef.current) return saving.current
    saving.current = saving.current.then(async () => {
      const body = textRef.current
      if (body === saved.current || sendingRef.current) return
      try {
        await saveThreadDraft({ data: { postId, text: body } })
        saved.current = body
        if (textRef.current === body) localStorage.removeItem(draftKey(postId))
      } catch {
        // Kept in this browser; tried again on the next change or the next time the box opens.
      }
    })
    return saving.current
  }, [postId])

  useEffect(() => {
    if (text === saved.current) localStorage.removeItem(draftKey(postId))
    else {
      keepLocal(draftKey(postId), text)
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, DRAFT_SAVE_MS)
    }
  }, [text, postId, flush])

  // Leaving (the app goes to the background, the thread closes): save now, not in a moment.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      void flush()
    }
  }, [flush])

  // Changed on another device (typed there, or sent): take it, unless something's being typed here.
  useEffect(() => {
    const d = draft ?? ''
    if (d === saved.current) return
    const idle = textRef.current === saved.current && !localStorage.getItem(draftKey(postId)) && document.activeElement !== ta.current
    if (!idle) return
    saved.current = d
    setTextState(d)
  }, [draft, postId])

  const [sending, setSending] = useState(false)

  // From an item's 💬: quote it and put the cursor after it.
  useEffect(() => {
    const quote = sessionStorage.getItem(quoteKey(postId))
    if (!quote) return
    sessionStorage.removeItem(quoteKey(postId))
    setTextState((t) => `> ### ${quote}\n${t}`)
    setTimeout(() => {
      const el = ta.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 50)
  }, [postId])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    sendingRef.current = true
    // A draft save still on its way mustn't bring the draft back after the reply (which removes it).
    clearTimeout(timer.current)
    await saving.current
    try {
      const r = await postReply({ data: { postId, text: body } })
      saved.current = ''
      setTextState((t) => afterSend(t, body))
      // Here too, for the draft: the thread may be closed by now.
      textRef.current = afterSend(textRef.current, body)
      if (textRef.current) keepLocal(draftKey(postId), textRef.current)
      else localStorage.removeItem(draftKey(postId))
      if (r.error) toast.error(r.error)
      onSent()
      router.invalidate()
    } catch (e) {
      failed(e)
    } finally {
      setSending(false)
      sendingRef.current = false
      void flush()
    }
  }

  return (
    <Composer
      ta={ta}
      text={text}
      setText={setTextState}
      placeholder="Reply…"
      send="Send"
      sending={sending}
      onSend={send}
      voice={{ id: noteId, label: 'this thread' }}
      postId={postId}
      agents={agents}
    />
  )
}

/** "✎ Post updated 08:20" between replies, where the post got a new version (the job ran again). */
function PostUpdated({ at }: { at: number }) {
  return (
    <div className="px-4 py-1.5 text-center text-xs text-muted-foreground md:px-5">
      ✎ Post updated {shortTime(at)}
    </div>
  )
}

/**
 * The thread. `onClose` closes it; `onChannel` (the #channel in the header) shows its channel, else
 * closing does. `back`, when it was opened from elsewhere, is a ‹ to there: on every screen, or
 * with `phoneOnly` where that page isn't beside it (the Threads page).
 */
export function ThreadView({
  data,
  onClose,
  onChannel = onClose,
  back,
}: {
  data: ThreadPage
  onClose: () => void
  onChannel?: () => void
  back?: { label: string; go: (by: 'arrow') => void; phoneOnly?: boolean }
}) {
  const router = useRouter()
  const { post, replies, channel } = data
  const dm = useDmWith(channel.id)
  const fallback = useAssistant()
  const assistant = (dm ?? fallback).label
  const [newAfter] = useState(data.lastReadId)
  const end = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const lastId = replies.at(-1)?.id ?? 0
  const [openItem] = useState(() => {
    if (typeof window === 'undefined') return null
    const q = sessionStorage.getItem(quoteKey(post.id))
    return q ? q.trim() : null
  })

  // On screen: a reminder about the post is read (not in its loader: that runs for preloads too).
  useEffect(() => void threadShown({ data: post.id }).catch(() => {}), [post.id])

  // Read as it's seen: on arrival and as answers come in.
  const marked = useRef(0)
  useEffect(() => {
    if (lastId > data.lastReadId && lastId > marked.current) {
      marked.current = lastId
      setThreadRead({ data: { postId: post.id, lastReadId: lastId } }).then(() => router.invalidate())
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

  // Arrive at the start of a linked reply (#m<id>), else of the first new one, else of the last
  // one (answers are often longer than the screen: their start, not their end); no replies, the post
  // (the item asked about, when opened from its 💬).
  useEffect(() => {
    const target = /^#m\d+$/.test(window.location.hash) ? document.getElementById(window.location.hash.slice(1)) : null
    const at = replies.find((r) => r.id > newAfter && r.author !== 'me') ?? replies.at(-1)
    const item = openItem
      ? Array.from(top.current?.querySelectorAll<HTMLElement>('.md > h3') ?? []).find((h) => h.textContent?.trim() === openItem)
      : undefined
    if (item) item.style.scrollMarginTop = 'calc(var(--pane-header) + 2.5rem)'
    const start = target ?? (at ? document.getElementById(`m${at.id}`) : (item ?? top.current))
    const go = () => start?.scrollIntoView({ block: 'start' })
    go()
    // Stay there while the page settles (the router's scroll reset comes after this effect, more
    // than once on a phone, and pictures load), until I scroll myself (as in c.$channel.tsx).
    const unsub = router.subscribe('onRendered', go)
    const list = end.current?.parentElement
    const settle = list ? new ResizeObserver(go) : null
    if (list) settle!.observe(list)
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    const stop = () => {
      unsub()
      settle?.disconnect()
      for (const e of events) window.removeEventListener(e, stop, true)
    }
    for (const e of events) window.addEventListener(e, stop, true)
    const timer = setTimeout(stop, 2500)
    return () => {
      stop()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, [])
  // A new answer (or my reply) while open: follow it down.
  const count = useRef(replies.length)
  useEffect(() => {
    if (replies.length > count.current) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    count.current = replies.length
  }, [replies.length])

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
  const threadNote = post.noteId ? post.noteId.replace(/\/([^/]+)$/, '/Threads/$1') : `Inbox/Thread ${post.id}`

  // The post, then its replies, as in a channel: days, and one byline for posts close together.
  const days = byDay([post, ...replies])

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
            aria-label={`Back to #${channel.name}`}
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
            title={`Show #${channel.name}`}
            className="truncate text-sm font-normal text-muted-foreground hover:text-foreground hover:underline"
          >
            #{channel.name}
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
            <DayDivider day={day} />
            {ms.map((m, i) => {
              if (m.id === post.id)
                return (
                  <div key={m.id} ref={top} className="scroll-mt-[calc(var(--pane-header)+3rem)]">
                    <MessageItem m={post} inThread />
                  </div>
                )
              const r = m as ThreadPage['replies'][number]
              const updated = showUpdated && r.id === replies[updatedBefore].id
              return (
                <Fragment key={r.id}>
                  {updated && <PostUpdated at={post.createdAt} />}
                  <MessageItem
                    m={r}
                    compact={!updated && continues(ms[i - 1], r)}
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
        <ReplyBox postId={post.id} noteId={threadNote} draft={data.draft} agents={data.mentionable} onSent={() => setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 100)} />
      )}
    </div>
  )
}
