import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { CardHead, CardsFoot, CardsPage } from '#/components/CardsPage'
import { MessageItem } from '#/components/MessageItem'
import { byDay, continues } from '#/components/messages/days'
import { CardReply, CardReplyBar } from '#/components/threads/CardReply'
import { useOpenThread } from '#/components/threads/open-thread'
import { DayDivider } from '#/components/PaneHeader'
import { PageMenu } from '#/components/RowMenu'
import { getCatchUp } from '#/functions/catch-up'
import type { CatchUpCard, CatchUpChannel } from '#/functions/catch-up'
import { useDmWith } from '#/hooks/use-assistant'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { closeOverlay } from '#/lib/overlay'
import { catchUpLink, channelLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'

// Catch up: one channel with new posts at a time (thread answers are on Threads & DMs; what I snoozed, on
// Reminders; notes others changed, on New in notes). "Mark read" (a swipe right) or "Keep unread" (left) moves on
// to the next, until you're through; Undo goes back one. Then, or with nothing new, the list of every
// channel's posts, new and read (catch-up_.all.{-$thread}.tsx), which has Mark all read; "See all posts" goes there sooner.
export const Route = createFileRoute('/catch-up')({
  loader: () => getCatchUp(),
  // Never the cards of an earlier look: the pass keeps those it starts with (hooks/use-cards-pass.ts), and the list may have marked some since.
  gcTime: 0,
  head: () => ({ meta: [{ title: 'Catch up · Nocha' }] }),
  component: CatchUp,
})

function CatchUp() {
  const router = useRouter()
  const loaded: CatchUpCard[] = Route.useLoaderData()
  const pass = useCardsPass('/catch-up', loaded)
  const { cards, card, i } = pass
  const open = useOpenThread(card?.channel.name ?? '', 'catch-up')

  // Nothing (left) to go through: back to the list this was opened from, or it in this page's place.
  const toList = () => closeOverlay(router, router.buildLocation(catchUpLink()).href)
  useEffect(() => {
    if (card) return
    if (cards.length > 0)
      toast("You're all caught up", {
        description: `${pass.marked} of ${cards.length} marked read`,
        action: pass.undoInToast(),
      })
    toList()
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

  if (!card) return null
  const only = onlyPost(card)
  const openThread: OpenThread = (postId, item) => {
    pass.leave()
    open(postId, item)
  }
  const next = cards.at(i + 1)
  return (
    <CardsPage
      at={i}
      left={cards.length - i}
      startAt={pass.startAt}
      head={<ChannelHead card={card} onLeave={pass.leave} />}
      nextHead={next && <ChannelHead card={next} />}
      onUndo={pass.undo}
      bar={only !== null && <CardReplyBar key={only} postId={only} onOpenThread={() => openThread(only)} />}
      keep={{ label: 'Keep unread', go: () => pass.next() }}
      mark={{ label: 'Mark read', go: () => pass.next(markRead(card)) }}
      foot={<CardsFoot onClick={toList}>See all posts</CardsFoot>}
    >
      <ChannelPosts card={card} openThread={openThread} replies={only === null} />
    </CardsPage>
  )
}

/** The channel, which opens it (`onLeave`: it is; none: the card behind, only seen), and how many posts are new. */
function ChannelHead({ card, onLeave }: { card: CatchUpChannel; onLeave?: () => void }) {
  const named = useChannelNamed()
  const name = named(card.channel.name)
  return (
    <CardHead
      icon={card.channel.icon}
      name={
        onLeave ? (
          <PageMenu title={name}>
            {(ref) => (
              <Link ref={ref} {...channelLink(card.channel.name)} onClick={onLeave} className="underline-offset-4 select-none [-webkit-touch-callout:none] hover:underline">
                {name}
              </Link>
            )}
          </PageMenu>
        ) : (
          name
        )
      }
    >
      {card.unread > card.messages.length ? `The first ${card.messages.length} of ${card.unread} new messages` : `${card.unread} new ${card.unread === 1 ? 'message' : 'messages'}`}
    </CardHead>
  )
}

/** The card's post, if it has just one; null: several. */
const onlyPost = (card: CatchUpChannel) => (card.messages.length === 1 ? card.messages[0].id : null)

type OpenThread = (postId: number, item?: string) => void

/** `replies`: Reply under each post (several; a card with one has the box along its bottom). */
function ChannelPosts({ card, openThread, replies }: { card: CatchUpChannel; openThread: OpenThread; replies: boolean }) {
  // As in its channel: a feed's entries, but messages in a DM or the Journal.
  const dm = useDmWith(card.channel.id)
  const isFeed = !dm && card.channel.id !== 'daily'
  const reply = (id: number) => (replies ? <CardReply postId={id} onOpenThread={() => openThread(id)} /> : undefined)
  return (
    <>
      {byDay(card.messages).map(({ day, messages: ms }) => (
        <section key={day + ms[0].id} className="relative">
          <DayDivider day={day} />
          {ms.map((m, j) => (
            <MessageItem
              key={m.id}
              m={m}
              compact={continues(ms[j - 1], m)}
              feed={isFeed ? { fold: false, rule: j > 0 } : undefined}
              onOpenThread={(item) => openThread(m.id, item)}
              reply={reply(m.id)}
              replyBoxed={!replies}
            />
          ))}
        </section>
      ))}
    </>
  )
}
