import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { MessageItem, byDay, continues } from '#/components/MessageItem'
import { DayDivider, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getCatchUp } from '#/functions/nocha'
import type { CatchUpCard, CatchUpChannel } from '#/functions/nocha'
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

function CatchUp() {
  const router = useRouter()
  // A snapshot for this pass: live updates mustn't reshuffle the cards under your thumb.
  const loaded: CatchUpCard[] = Route.useLoaderData()
  const [cards] = useState(loaded)
  const [i, setI] = useState(0)
  const [read, setRead] = useState(0)
  const card = cards[i]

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

  // Each card starts at its top (its first new message). The router's scroll restoration runs on
  // 'onRendered', after this effect: on arrival it puts back the scroll of the page I came from, and
  // after "Mark read" (router.invalidate) how far down I'd read the last card. So scroll again then.
  useEffect(() => {
    // Wide screens scroll the pane, phones the page.
    const top = () => {
      window.scrollTo(0, 0)
      document.getElementById('pane')?.scrollTo(0, 0)
    }
    top()
    const unsub = router.subscribe('onRendered', () => {
      top()
      unsub()
    })
    const timer = setTimeout(unsub, 3000)
    return () => {
      unsub()
      clearTimeout(timer)
    }
  }, [i, router])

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

  return (
    <div>
      <PaneHeader title="Catch up">
        {card && (
          <>
            <span className="text-sm text-muted-foreground tabular-nums">
              {i + 1} of {cards.length}
            </span>
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={markAll}>
              Mark all read
            </Button>
          </>
        )}
      </PaneHeader>

      {card ? (
        <>
          <ChannelCard card={card} />
          <div className="fixed inset-x-0 bottom-0 z-10 flex gap-2.5 border-t bg-background/90 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-md md:right-3 md:bottom-3 md:left-[calc(4.5rem+280px)] md:rounded-b-lg">
            <Button variant="outline" size="lg" className="flex-1" onClick={() => next(false)}>
              Keep unread
            </Button>
            <Button size="lg" className="flex-1" onClick={() => next(true)}>
              Mark read <Check />
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function ChannelCard({ card }: { card: CatchUpChannel }) {
  return (
        <>
          <div className="flex items-center gap-3 px-4 pt-4 pb-1 md:px-5">
            <IconTile icon={card.channel.icon} seed={card.channel.id} />
            <div>
              <Link
                to="/c/$channel"
                params={{ channel: card.channel.name }}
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
          <div className="pb-32">
            {card.reminders.length > 0 && (
              <section className="border-b pb-2">
                {card.reminders.map((m) => (
                  <MessageItem key={m.id} m={m} />
                ))}
              </section>
            )}
            {byDay(card.messages).map(({ day, messages: ms }) => (
              <section key={day + ms[0].id} className="relative">
                <DayDivider day={day} />
                {ms.map((m, j) => (
                  <MessageItem key={m.id} m={m} compact={continues(ms[j - 1], m)} />
                ))}
              </section>
            ))}
          </div>
        </>
  )
}
