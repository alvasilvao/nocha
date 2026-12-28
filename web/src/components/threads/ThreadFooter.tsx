// The footer on a post in its channel: 💬 Reply · replies · answering.
import { Loader2, MessageSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Message } from '#/functions/messages'
import { useOpenDm } from '#/hooks/use-assistant'
import { clock } from '#/lib/dates'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'
import type { RunView } from '#/server/answer-runs.server'
import type { ThreadInfo } from '#/server/threads.server'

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
export const answererOf = (m: { author: string; authorName: string }, assistant: string) => (m.author === 'me' ? assistant : m.authorName)

/** "⟳ Nocha is answering… 1:23", and with `lastStep` what it's doing now ("· 🌐 1177.se"). */
export function Answering({ run, who, lastStep = false }: { run: RunView; who: string; lastStep?: boolean }) {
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
 * `boxed`: its reply box is on the page already (CardReplyBar), so no 💬 Reply beside it.
 */
export function ThreadFooter({ m, t, boxed = false, onOpen }: { m: Message; t: ThreadInfo; boxed?: boolean; onOpen: () => void }) {
  const assistant = useOpenDm().label
  const ui = useParts()
  if (t.replies === 0 && !t.answering && (boxed || !t.botAnswers)) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'mt-1 inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-1.5 -ml-1.5 text-[13px] hover:bg-muted',
        t.unread ? ui.unreadTitle : 'text-muted-foreground',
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
              · <span className={cn(ui.unreadDot, 'size-2')} /> {t.unread} new
            </span>
          )}
        </>
      )}
    </button>
  )
}

export const shortTime = (t: number) => {
  const d = new Date(t)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
