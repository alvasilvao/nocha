import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CardHead, CardsFoot, CardsPage } from '#/components/CardsPage'
import { heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { getNotesNews } from '#/functions/catch-up'
import type { NewRun } from '#/functions/catch-up'
import { noteSlug } from '#/lib/note-links'
import { fromNow } from '#/lib/dates'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { closeOverlay } from '#/lib/overlay'
import { writerIcon, writerName } from '#/lib/writer'
import { noteName } from '#/lib/post-title'

// New in notes: notes someone else changed since I saw them (server/notes-new.server.ts), a card per
// run: a job's run or its after, a reply, Claude, a stretch of edits outside Nocha. What a channel's
// post already says isn't here, nor Archive/. "Mark seen" or "Keep unseen" moves on to the next, as
// Catch up does for posts, and Undo goes back one. Then, or with nothing new, the list of every run,
// seen and not (notes-news_.all.tsx), which has Mark all seen; "See all updates" goes there sooner.
export const Route = createFileRoute('/notes-news')({
  loader: () => getNotesNews(),
  // As Catch up's: never the cards of an earlier look.
  gcTime: 0,
  head: () => ({ meta: [{ title: 'New in notes · Nocha' }] }),
  component: NotesNews,
})

function NotesNews() {
  const router = useRouter()
  const loaded: NewRun[] = Route.useLoaderData()
  const pass = useCardsPass('/notes-news', loaded)
  const { cards, card, i } = pass

  // Nothing (left) to go through: back to the list this was opened from, or it in this page's place.
  const toList = () => closeOverlay(router, '/notes-news/all')
  useEffect(() => {
    if (card) return
    if (cards.length > 0)
      toast("You're all caught up on notes", {
        description: `${pass.marked} of ${cards.length} marked seen`,
        action: pass.undoInToast(),
      })
    toList()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the cards run out
  }, [card])

  // Each in the version on its card: one changed since stays new.
  const markSeen = (run: NewRun) => async (undoKey: string) => {
    try {
      const r = await enqueue({ kind: 'notes-seen', notes: run.notes.map((n) => ({ id: n.id, hash: n.hash })), left: cards.length - pass.marked - 1, undoKey })
      if (r === 'queued') savedOffline('Marked seen on this device')
      return true
    } catch (e) {
      failed(e, "Couldn't mark it seen")
      return false
    }
  }

  if (!card) return null
  const next = cards.at(i + 1)
  return (
    <CardsPage
      at={i}
      left={cards.length - i}
      startAt={pass.startAt}
      head={<RunHead card={card} />}
      nextHead={next && <RunHead card={next} />}
      onUndo={pass.undo}
      keep={{ label: 'Keep unseen', go: () => pass.next() }}
      mark={{ label: 'Mark seen', go: () => pass.next(markSeen(card)) }}
      foot={<CardsFoot onClick={toList}>See all updates</CardsFoot>}
    >
      <RunCard card={card} onLeave={pass.leave} />
    </CardsPage>
  )
}

/** Whose run, how, when, and where its notes are. */
function RunHead({ card }: { card: NewRun }) {
  const [now] = useState(() => Date.now())
  const folders = [...new Set(card.notes.map((n) => n.folder || 'Notes'))]
  return (
    <CardHead icon={writerIcon(card.who)} name={writerName(card.who)}>
      {[card.how, fromNow(card.at, now), `${card.notes.length} ${card.notes.length === 1 ? 'note' : 'notes'} in ${folders.join(', ')}`].filter(Boolean).join(' · ')}
    </CardHead>
  )
}

/** One run's notes: each with the lines added since I saw it. `onLeave`: a note is opened. */
function RunCard({ card, onLeave }: { card: NewRun; onLeave: () => void }) {
  const menus = useAllNotes()
  const [now] = useState(() => Date.now())
  return (
    <div className="flex flex-col gap-4 px-4 pt-3 md:px-5">
      {card.notes.map((n) => (
        <article key={n.id} className="rounded-lg border p-3">
          <NoteMenu<HTMLDivElement> note={n} notes={menus}>
            {(ref, menuOpen) => (
              <div ref={ref} data-menu={menuOpen ? '' : undefined} className={`${heldRow} -mx-1 rounded-md px-1`}>
                <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} onClick={onLeave} className="font-medium hover:underline underline-offset-4">
                  {noteName(n.title)}
                </Link>
                {n.folder && <span className="ml-2 text-xs text-muted-foreground">{n.folder}</span>}
              </div>
            )}
          </NoteMenu>
          <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
            {n.changes.slice(0, 3).map((c) => (
              <li key={c.id} suppressHydrationWarning>
                {c.who !== card.who && <span className="font-medium text-foreground">{c.who} · </span>}
                {c.summary} · {fromNow(c.at, now)}
              </li>
            ))}
            {n.changes.length > 3 && <li>and {n.changes.length - 3} earlier</li>}
          </ul>
          {n.added.length > 0 && (
            <ul className="mt-2 flex flex-col gap-0.5 border-l-2 border-primary/40 pl-2.5 text-sm">
              {n.added.map((l, i) => (
                <li key={i} className="line-clamp-2 whitespace-pre-wrap">
                  {l}
                </li>
              ))}
            </ul>
          )}
          {(n.more > 0 || n.removed > 0) && (
            <p className="mt-1 text-xs text-muted-foreground">
              {[n.more > 0 && `${n.more} more new ${n.more === 1 ? 'line' : 'lines'}`, n.removed > 0 && `${n.removed} ${n.removed === 1 ? 'line' : 'lines'} removed`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </article>
      ))}
    </div>
  )
}
