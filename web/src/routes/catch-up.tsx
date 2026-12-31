import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { memo, useEffect } from 'react'
import { toast } from 'sonner'
import { CardHead, CardsDone, CardsFoot, CardsPage } from '#/components/CardsPage'
import { MessageItem } from '#/components/MessageItem'
import { MessageDays } from '#/components/messages/MessageDays'
import { CardReply, CardReplyBar } from '#/components/threads/CardReply'
import { useOpenThread } from '#/components/threads/open-thread'
import { PageMenu } from '#/components/RowMenu'
import { getCatchUp } from '#/functions/catch-up'
import type { CatchUpCard, CatchUpChannel } from '#/functions/catch-up'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, queuedShown } from '#/lib/outbox'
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

  // Nothing (left) to go through: back to the list this was opened from, or it in this page's place.
  const toList = () => closeOverlay(router, router.buildLocation(catchUpLink()).href)
  useEffect(() => {
    if (card) return
    if (cards.length > 0)
      toast("You're all caught up", {
        description: `${pass.marked} of ${cards.length} marked read`,
        action: pass.undoInToast(),
      })
    // With the last mark on it, not its dot for a moment.
    let here = true
    void queuedShown().then(() => here && toList())
    return () => {
      here = false
    }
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

  if (!card) return cards.length > 0 ? <CardsDone /> : null
  return (
    <CardsPage
      cards={cards}
      at={i}
      card={(c) => ({
        head: <ChannelHead card={c} />,
        body: <ChannelPosts card={c} />,
        bar: c.messages.length === 1 && <PostReply card={c} />,
      })}
      startAt={pass.startAt}
      onUndo={pass.undo}
      keep={{ label: 'Keep unread', go: () => pass.next() }}
      mark={{ label: 'Mark read', go: () => pass.next(markRead(card)) }}
      foot={<CardsFoot onClick={toList}>See all posts</CardsFoot>}
    />
  )
}

/** The channel, which opens it, and how many posts are new. */
const ChannelHead = memo(function ChannelHead({ card }: { card: CatchUpChannel }) {
  const named = useChannelNamed()
  const name = named(card.channel.name)
  return (
    <CardHead
      icon={card.channel.icon}
      name={
        <PageMenu title={name}>
          {(ref) => (
            <Link ref={ref} {...channelLink(card.channel.name)} className="underline-offset-4 select-none [-webkit-touch-callout:none] hover:underline">
              {name}
            </Link>
          )}
        </PageMenu>
      }
    >
      {card.unread > card.messages.length ? `The first ${card.messages.length} of ${card.unread} new messages` : `${card.unread} new ${card.unread === 1 ? 'message' : 'messages'}`}
    </CardHead>
  )
})

// Memo, as the head: moving on doesn't draw the cards built already again.
/** The new posts. Several have Reply under each; one alone has the box along the card's bottom (PostReply). */
const ChannelPosts = memo(function ChannelPosts({ card }: { card: CatchUpChannel }) {
  const openThread = useOpenThread(card.channel.name, 'catch-up')
  const several = card.messages.length > 1
  const reply = (id: number) => (several ? <CardReply postId={id} onOpenThread={() => openThread(id)} /> : undefined)
  return (
    <MessageDays messages={card.messages}>
      {(m, place) => <MessageItem m={m} place={place} onOpenThread={(item) => openThread(m.id, item)} reply={reply(m.id)} replyBoxed={!several} />}
    </MessageDays>
  )
})

const PostReply = memo(function PostReply({ card }: { card: CatchUpChannel }) {
  const openThread = useOpenThread(card.channel.name, 'catch-up')
  const { id } = card.messages[0]
  return <CardReplyBar postId={id} onOpenThread={() => openThread(id)} />
})
