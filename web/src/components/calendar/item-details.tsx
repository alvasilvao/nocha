// What the calendar shows of an opened post or reminder, an outside calendar's event and a scheduled run.
// A to-do: TodoDetail.tsx. A daily note: NoteDetail.tsx.
import { Loader2, MessageSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentsMark } from '#/components/place-marks'
import { AgentIcon } from '#/components/AgentIcon'
import { ChannelIcon } from '#/components/ChannelIcon'
import { MessageItem } from '#/components/MessageItem'
import { NotHere } from '#/components/PageNotice'
import { MessageDays } from '#/components/messages/MessageDays'
import { OpenLink, When } from '#/components/calendar/item-parts'
import { getCalendarPost } from '#/functions/calendar'
import type { CalItem } from '#/functions/calendar'
import { hm, longDay } from '#/lib/dates'

// ── A post or a reminder ────────────────────────────────────────────────────────────────

export function PostDetail({ item }: { item: CalItem }) {
  const id = Number(item.id.slice(2))
  const [post, setPost] = useState<Awaited<ReturnType<typeof getCalendarPost>> | undefined>(undefined)
  useEffect(() => {
    let live = true
    getCalendarPost({ data: id })
      .then((p) => live && setPost(p))
      .catch(() => live && setPost(null))
    return () => {
      live = false
    }
  }, [id])

  return (
    <>
      {item.kind === 'reminder' && (
        <p className="text-sm text-muted-foreground">
          ⏰ Reminder · {longDay(item.day)}, <span className="tabular-nums">{item.time !== null ? hm(new Date(item.time)) : ''}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <OpenLink href={`/messages/${id}`}>
          <ChannelIcon className="size-3.5" />
          Open in {item.sub}
        </OpenLink>
        {post && !!post.thread?.replies && (
          <OpenLink href={`/messages/${id}`}>
            <MessageSquare className="size-3.5" />
            {post.thread.replies} {post.thread.replies === 1 ? 'reply' : 'replies'}
          </OpenLink>
        )}
      </div>
      {post === undefined ? (
        <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
      ) : post === null ? (
        <NotHere what="post" onClose={null} />
      ) : (
        // As at the head of its thread, the full width of the panel.
        <div className="-mx-4">
          <MessageDays messages={[post]}>{(m, place) => <MessageItem m={m} place={place} inThread />}</MessageDays>
        </div>
      )}
    </>
  )
}

// ── An event of an outside calendar ─────────────────────────────────────────────────────

/** Read-only: its calendar's app is where it's changed. Its text is other people's: shown as text. */
export function EventDetail({ item }: { item: CalItem }) {
  return (
    <>
      <div>
        <h3 className="text-lg leading-snug font-semibold">{item.title}</h3>
        <When item={item} />
        <p className="flex items-center gap-1.5 pt-1 text-sm text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
          {item.sub}
        </p>
      </div>
      {item.location && <p className="text-sm break-words">📍 {item.location}</p>}
      {item.description && <p className="rounded-xl border bg-card p-3 text-sm break-words whitespace-pre-wrap">{item.description}</p>}
    </>
  )
}

// ── A scheduled run ─────────────────────────────────────────────────────────────────────

export function JobDetail({ item, items }: { item: CalItem; items: CalItem[] }) {
  const job = item.id.split(':')[1]
  const next = items.filter((x) => x.kind === 'job' && x.id.split(':')[1] === job && x.time! > item.time!).slice(0, 6)
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {item.icon && <span className="mr-1.5"><AgentIcon icon={item.icon} /></span>}
          {item.title}
        </h3>
        <When item={item} />
      </div>
      {next.length > 0 && (
        <div>
          <p className="pb-1 text-xs font-medium text-muted-foreground">Then</p>
          <ul className="space-y-0.5 text-sm tabular-nums">
            {next.map((x) => (
              <li key={x.id}>
                {longDay(x.day)}, {hm(new Date(x.time!))}
              </li>
            ))}
          </ul>
        </div>
      )}
      <OpenLink href={item.href!}>
        {item.href?.startsWith('/agents') ? <AgentsMark className="size-3.5" /> : <ChannelIcon className="size-3.5" />}
        {item.href?.startsWith('/agents') ? 'Open on Agents' : 'Open its channel'}
      </OpenLink>
    </>
  )
}
