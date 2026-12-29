// Messages in days: the one list of posts, for a channel, a thread and a card on Catch up. It says where each post
// sits among the others; what a post looks like is its own (Message.look, components/MessageItem.tsx).
import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { DayDivider } from '#/components/PaneHeader'
import { byDay, placeIn } from '#/components/messages/days'
import type { Place } from '#/components/messages/days'
import type { Message } from '#/functions/messages'

export function MessageDays<M extends Message>({
  messages,
  breakAt,
  track,
  className,
  children,
}: {
  messages: M[]
  /** Something is drawn above this post ("New", "Post updated"): it starts afresh. */
  breakAt?: number
  /** Its page's header names the day being read (HeaderDay). */
  track?: boolean
  className?: string
  /** A post: a MessageItem given its `place`. */
  children: (m: M, place: Place) => ReactNode
}) {
  return byDay(messages).map(({ day, messages: ms }) => (
    <section key={day + ms[0].id} data-day={track ? day : undefined} className={className ? `relative ${className}` : 'relative'}>
      {/* A day of the Journal starts with the day, as its title. */}
      {ms[0].look !== 'day' && <DayDivider day={day} />}
      {ms.map((m, i) => (
        <Fragment key={m.id}>{children(m, placeIn(ms[i - 1], m, m.id === breakAt))}</Fragment>
      ))}
    </section>
  ))
}
