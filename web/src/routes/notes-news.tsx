import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Fragment, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CardHead, CardsDone, CardsFoot, CardsPage } from '#/components/CardsPage'
import { heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { getNotesNews } from '#/functions/catch-up'
import type { NewRun } from '#/functions/catch-up'
import { noteSlug } from '#/lib/note-links'
import { fromNow } from '#/lib/dates'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, queuedShown } from '#/lib/outbox'
import { closeOverlay } from '#/lib/overlay'
import { writerIcon, writerName } from '#/lib/writer'
import { noteName } from '#/lib/post-title'
import type { Bit } from '#/lib/note-diff'
import { cn } from '#/lib/utils'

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
    // With the last mark on it, not its dot for a moment.
    let here = true
    void queuedShown().then(() => here && toList())
    return () => {
      here = false
    }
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

  if (!card) return cards.length > 0 ? <CardsDone /> : null
  return (
    <CardsPage
      cards={cards}
      at={i}
      card={(c) => ({ head: <RunHead card={c} />, body: <RunCard card={c} /> })}
      startAt={pass.startAt}
      onUndo={pass.undo}
      keep={{ label: 'Keep unseen', go: () => pass.next() }}
      mark={{ label: 'Mark seen', go: () => pass.next(markSeen(card)) }}
      foot={<CardsFoot onClick={toList}>See all updates</CardsFoot>}
    />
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

/**
 * One run: what it did in a sentence, then each note with what's new, gone or reworded since I saw it.
 * Those with no line of text changed are one quiet line at the end.
 */
function RunCard({ card }: { card: NewRun }) {
  const menus = useAllNotes()
  const quiet = card.notes.filter((n) => n.did === 'quiet')
  return (
    <div className="flex flex-col gap-4 px-4 pt-3 md:px-5">
      <p className="text-[15px]/6 text-pretty">{card.says}.</p>
      {card.notes
        .filter((n) => n.did !== 'quiet')
        .map((n) => (
          <article key={n.id} className="rounded-lg border p-3">
            <NoteMenu<HTMLDivElement> note={n} notes={menus}>
              {(ref, menuOpen) => (
                <div ref={ref} data-menu={menuOpen ? '' : undefined} className={`${heldRow} -mx-1 rounded-md px-1`}>
                  <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} className="font-medium hover:underline underline-offset-4">
                    {noteName(n.title)}
                  </Link>
                  {n.folder && <span className="ml-2 text-xs text-muted-foreground">{n.folder}</span>}
                </div>
              )}
            </NoteMenu>
            <p className="mt-0.5 text-xs text-muted-foreground">{[n.words, alsoBy(n, card.who)].filter(Boolean).join(' · ')}</p>
            {n.diff.map((g, i) => (
              <div key={i} className="mt-2">
                {g.under && g.under !== 'Mentions' && <p className="mb-0.5 text-xs font-medium text-muted-foreground">{g.under}</p>}
                <ul className="flex flex-col gap-1 text-sm">
                  {g.lines.map((l, j) => (
                    <li key={j} className={cn('border-l-2 pl-2.5', l.now ? 'border-primary/40' : 'border-border')}>
                      {l.was && (
                        <del className="line-clamp-2 whitespace-pre-wrap text-muted-foreground line-through decoration-muted-foreground/50">
                          <span className="sr-only">Before: </span>
                          <Bits bits={l.was} />
                        </del>
                      )}
                      {l.now && (
                        <span className="line-clamp-3 whitespace-pre-wrap">
                          {l.was && <span className="sr-only">Now: </span>}
                          <Bits bits={l.now} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {n.moreDiff > 0 && <p className="mt-1.5 text-xs text-muted-foreground">and {n.moreDiff} more {n.moreDiff === 1 ? 'change' : 'changes'}</p>}
          </article>
        ))}
      {quiet.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Only spacing, order or properties changed in{' '}
          {quiet.map((n, i) => (
            <Fragment key={n.id}>
              {i > 0 && ', '}
              <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} className="hover:underline underline-offset-4">
                {noteName(n.title)}
              </Link>
            </Fragment>
          ))}
        </p>
      )}
    </div>
  )
}

/** A line, its changed words darker. */
const Bits = ({ bits }: { bits: Bit[] }) => bits.map((b, i) => (b.hot ? <span key={i} className="rounded-sm bg-primary/15 text-foreground">{b.t}</span> : <Fragment key={i}>{b.t}</Fragment>))

/** Others who changed it since I saw it: what the card shows is theirs too. */
function alsoBy(n: NewRun['notes'][number], who: string) {
  const others = [...new Set(n.changes.map((c) => c.who).filter((w) => w !== who))]
  return others.length ? `also by ${others.map(writerName).join(', ')}` : ''
}
