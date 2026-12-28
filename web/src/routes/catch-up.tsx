import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { CardsPage } from '#/components/CardsPage'
import { IconTile } from '#/components/IconTile'
import { MessageItem } from '#/components/MessageItem'
import { byDay, continues } from '#/components/messages/days'
import { CardReply, CardReplyBar } from '#/components/threads/CardReply'
import { useOpenThread } from '#/components/threads/open-thread'
import { DayDivider } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getCatchUp } from '#/functions/catch-up'
import type { CatchUpCard, CatchUpChannel } from '#/functions/catch-up'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { goBack } from '#/lib/page-transition'
import { channelLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Catch up: one channel with new posts at a time (thread answers are on Threads; notes others changed,
// on New in notes). "Mark read" or "Keep unread" moves on to the next, until you're through; Undo goes back one. "Mark all
// read" skips the rest: every channel and thread read at once (New in notes keeps its own).
export const Route = createFileRoute('/catch-up')({
  loader: () => getCatchUp(),
  head: () => ({ meta: [{ title: 'Catch up · Nocha' }] }),
  component: CatchUp,
})

function CatchUp() {
  const router = useRouter()
  const loaded: CatchUpCard[] = Route.useLoaderData()
  const pass = useCardsPass('/catch-up', loaded)
  const { cards, card, i } = pass
  const open = useOpenThread(card?.channel.name ?? '', 'catch-up')

  // Nothing (left) to catch up on: no empty page, go back home and say so in a toast.
  useEffect(() => {
    if (card) return
    if (cards.length === 0) toast("Nothing to catch up on")
    else
      toast("You're all caught up", {
        description: `${pass.marked} of ${cards.length} marked read`,
        action: pass.undoInToast(),
      })
    goBack(router, 'arrow')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the cards run out (the count is final then)
  }, [card])

  // Marking read goes through the outbox (lib/outbox.ts): offline, it's kept here and sent when the
  // Nocha is back, and Catch up moves on all the same.
  const markRead = (c: CatchUpCard) => async (undoKey: string) => {
    try {
      const r = await enqueue({
        kind: 'read-cursor',
        channelId: c.channel.id,
        lastReadId: c.upToId,
        reminders: c.reminders.length ? c.reminders.map((m) => m.id) : undefined,
        left: c.unread - c.messages.length,
        undoKey,
      })
      if (r === 'queued') savedOffline('Marked read on this device')
      return true
    } catch (e) {
      failed(e, "Couldn't mark it read")
      return false
    }
  }

  const markAll = () =>
    pass.all(async (undoKey) => {
      goBack(router, 'arrow') // at once: it's sent meanwhile
      let r: 'sent' | 'queued'
      try {
        r = await enqueue({ kind: 'all-read', notes: false, undoKey })
      } catch (e) {
        return failed(e, "Couldn't mark all read")
      }
      if (r === 'queued') savedOffline('All marked read on this device')
      else toast('All marked read', { action: pass.undoInToast(undoKey) })
    })

  if (!card) return null
  const only = onlyPost(card)
  const openThread: OpenThread = (postId, item) => {
    pass.leave()
    open(postId, item)
  }
  return (
    <CardsPage
      title="Catch up"
      at={i}
      startAt={pass.startAt}
      onUndo={pass.undo}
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
      bar={only !== null && <CardReplyBar key={only} postId={only} onOpenThread={() => openThread(only)} />}
      actions={
        <>
          <Button variant="outline" size="lg" className="flex-1" onClick={() => pass.next()}>
            Keep unread
          </Button>
          <Button size="lg" className="flex-1" onClick={() => pass.next(markRead(card))}>
            Mark read <Check />
          </Button>
        </>
      }
    >
      <ChannelCard card={card} openThread={openThread} onLeave={pass.leave} replies={only === null} />
    </CardsPage>
  )
}

/** The card's post, if it has just one (it may be both new and a reminder); null: several. */
function onlyPost(card: CatchUpChannel) {
  const ids = new Set([...card.reminders, ...card.messages].map((m) => m.id))
  return ids.size === 1 ? [...ids][0] : null
}

type OpenThread = (postId: number, item?: string) => void

/** `onLeave`: the channel is opened. `replies`: Reply under each post (several; a card with one has the box along its bottom). */
function ChannelCard({ card, openThread, onLeave, replies }: { card: CatchUpChannel; openThread: OpenThread; onLeave: () => void; replies: boolean }) {
  const named = useChannelNamed()
  const reply = (id: number) => (replies ? <CardReply postId={id} onOpenThread={() => openThread(id)} /> : undefined)
  return (
        <>
          <div className="flex items-center gap-3 px-4 pt-4 pb-1 md:px-5">
            <IconTile icon={card.channel.icon} seed={card.channel.id} />
            <div>
              <Link
                {...channelLink(card.channel.name)}
                onClick={onLeave}
                className="text-lg font-title hover:underline underline-offset-4"
              >
                {named(card.channel.name)}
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
                  <MessageItem key={m.id} m={m} onOpenThread={(item) => openThread(m.id, item)} reply={reply(m.id)} replyBoxed={!replies} />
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
                    reply={reply(m.id)}
                    replyBoxed={!replies}
                  />
                ))}
              </section>
            ))}
          </div>
        </>
  )
}
