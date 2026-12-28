import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Check, History } from 'lucide-react'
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
import { channelLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Catch up: one channel with new posts at a time (thread answers are on Threads & DMs; what I
// snoozed, on Reminders; notes others changed, on New in notes). "Mark read" or "Keep unread" moves on to the next, until you're through; Undo goes back one. "Mark all
// read" skips the rest: every channel read at once (the others keep their own). Then, or with nothing new, Earlier: posts already read (catch-up_.earlier.tsx).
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

  // Nothing (left) to catch up on: what I've read is next, in this page's place, so Back goes where Catch up was opened from.
  const toEarlier = () => void router.navigate({ to: '/catch-up/earlier', replace: true })
  useEffect(() => {
    if (card) return
    if (cards.length > 0)
      toast("You're all caught up", {
        description: `${pass.marked} of ${cards.length} marked read`,
        action: pass.undoInToast(),
      })
    toEarlier()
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
      toEarlier() // at once: it's sent meanwhile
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
          <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
            <Link to="/catch-up/earlier" onClick={pass.leave} aria-label="Earlier" title="Earlier: what you’ve read">
              <History />
            </Link>
          </Button>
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

/** The card's post, if it has just one; null: several. */
const onlyPost = (card: CatchUpChannel) => (card.messages.length === 1 ? card.messages[0].id : null)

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
                {card.unread > card.messages.length
                  ? `The first ${card.messages.length} of ${card.unread} new messages`
                  : `${card.unread} new ${card.unread === 1 ? 'message' : 'messages'}`}
              </div>
            </div>
          </div>
          <div>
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
