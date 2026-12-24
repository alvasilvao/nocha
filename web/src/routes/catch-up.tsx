import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { CardsPage } from '#/components/CardsPage'
import { IconTile } from '#/components/IconTile'
import { MessageItem } from '#/components/MessageItem'
import { byDay, continues } from '#/components/messages/days'
import { useOpenThread } from '#/components/threads/open-thread'
import { DayDivider } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getCatchUp } from '#/functions/catch-up'
import type { CatchUpCard, CatchUpChannel } from '#/functions/catch-up'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { goBack } from '#/lib/page-transition'

// Catch up: one channel with new posts at a time (thread answers are on Threads; notes others changed,
// on New in notes). "Mark read" or "Keep unread" moves on to the next, until you're through. "Mark all
// read" skips the rest: every channel and thread read at once (New in notes keeps its own).
export const Route = createFileRoute('/catch-up')({
  loader: () => getCatchUp(),
  head: () => ({ meta: [{ title: 'Catch up · Nocha' }] }),
  component: CatchUp,
})

/** The pass as it was when a thread was opened from it, for that history entry: Back returns to it. */
let left: { key: string | undefined; cards: CatchUpCard[]; i: number; read: number; y: number } | null = null

function CatchUp() {
  const router = useRouter()
  // A snapshot for this pass: live updates mustn't reshuffle the cards under your thumb.
  const loaded: CatchUpCard[] = Route.useLoaderData()
  const entry = router.history.location.state.__TSR_key
  const [resumed] = useState(() => (left && left.key === entry ? left : null))
  const [cards] = useState(resumed?.cards ?? loaded)
  const [i, setI] = useState(resumed?.i ?? 0)
  const [read, setRead] = useState(resumed?.read ?? 0)
  const card = cards[i]
  const leave = () => {
    const y = document.querySelector('[data-cards-scroll]')?.scrollTop ?? 0
    left = { key: entry, cards, i, read, y }
  }

  // Nothing (left) to catch up on: no empty page, go back home and say so in a toast.
  useEffect(() => {
    if (card) return
    if (cards.length === 0) toast("Nothing to catch up on")
    else
      toast("You're all caught up", {
        description: `${read} of ${cards.length} marked read`,
      })
    goBack(router, 'arrow')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the cards run out (read and the count are final then)
  }, [card])

  // Marking read goes through the outbox (lib/outbox.ts): offline, it's kept here and sent when the
  // Nocha is back, and Catch up moves on all the same.
  const next = async (markRead: boolean) => {
    if (markRead && card) {
      let r: 'sent' | 'queued' | null
      try {
        if (card.upToId || card.reminders.length)
          r = await enqueue({
            kind: 'read-cursor',
            channelId: card.channel.id,
            lastReadId: card.upToId,
            reminders: card.reminders.length ? card.reminders.map((m) => m.id) : undefined,
          })
        else r = null
      } catch (e) {
        return failed(e, "Couldn't mark it read")
      }
      if (r === 'queued') savedOffline('Marked read on this device')
      setRead((n) => n + 1)
    }
    setI((n) => n + 1)
  }

  const markAll = async () => {
    let r: 'sent' | 'queued'
    try {
      r = await enqueue({ kind: 'all-read', notes: false })
    } catch (e) {
      failed(e, "Couldn't mark all read")
      return
    }
    if (r === 'queued') savedOffline('All marked read on this device')
    else toast('All marked read')
    goBack(router, 'arrow')
  }

  if (!card) return null
  return (
    <CardsPage
      title="Catch up"
      at={i}
      startAt={resumed?.i === i ? resumed.y : 0}
      extra={
        <>
          <span className="text-sm text-muted-foreground tabular-nums">
            {i + 1} of {cards.length}
          </span>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={markAll}>
            Mark all read
          </Button>
        </>
      }
      actions={
        <>
          <Button variant="outline" size="lg" className="flex-1" onClick={() => next(false)}>
            Keep unread
          </Button>
          <Button size="lg" className="flex-1" onClick={() => next(true)}>
            Mark read <Check />
          </Button>
        </>
      }
    >
      <ChannelCard card={card} onLeave={leave} />
    </CardsPage>
  )
}

function ChannelCard({ card, onLeave }: { card: CatchUpChannel; onLeave: () => void }) {
  const open = useOpenThread(card.channel.name, 'catch-up')
  const openThread = (postId: number, item?: string) => {
    onLeave()
    open(postId, item)
  }
  return (
        <>
          <div className="flex items-center gap-3 px-4 pt-4 pb-1 md:px-5">
            <IconTile icon={card.channel.icon} seed={card.channel.id} />
            <div>
              <Link
                to="/c/$channel/{-$thread}"
                params={{ channel: card.channel.name, thread: undefined }}
                className="text-lg font-title hover:underline underline-offset-4"
              >
                # {card.channel.name}
              </Link>
              <div className="text-sm text-muted-foreground">
                {[
                  card.reminders.length > 0 && `⏰ ${card.reminders.length} ${card.reminders.length === 1 ? 'reminder' : 'reminders'}`,
                  card.unread > card.messages.length
                    ? `The first ${card.messages.length} of ${card.unread} new messages`
                    : card.unread > 0 && `${card.unread} new ${card.unread === 1 ? 'message' : 'messages'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </div>
          <div>
            {card.reminders.length > 0 && (
              <section className="border-b pb-2">
                {card.reminders.map((m) => (
                  <MessageItem key={m.id} m={m} onOpenThread={(item) => openThread(m.id, item)} />
                ))}
              </section>
            )}
            {byDay(card.messages).map(({ day, messages: ms }) => (
              <section key={day + ms[0].id} className="relative">
                <DayDivider day={day} />
                {ms.map((m, j) => (
                  <MessageItem
                    key={m.id}
                    m={m}
                    compact={continues(ms[j - 1], m)}
                    onOpenThread={(item) => openThread(m.id, item)}
                  />
                ))}
              </section>
            ))}
          </div>
        </>
  )
}
