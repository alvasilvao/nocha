import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { CardsPage } from '#/components/CardsPage'
import { IconTile } from '#/components/IconTile'
import { heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { Button } from '#/components/ui/button'
import { getNotesNews } from '#/functions/catch-up'
import type { NewRun } from '#/functions/catch-up'
import { noteSlug } from '#/lib/note-links'
import { fromNow } from '#/lib/dates'
import { useCardsPass } from '#/hooks/use-cards-pass'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { goBack } from '#/lib/page-transition'

// New in notes: notes someone else changed since I saw them (server/notes-new.server.ts), a card per
// run: a job's run or its after, a reply, Claude, a stretch of edits outside Nocha. What a channel's
// post already says isn't here, nor Archive/. "Mark seen" or "Keep unseen" moves on to the next, as
// Catch up does for posts, and Undo goes back one; "Mark all seen", every note on every card.
export const Route = createFileRoute('/notes-news')({
  loader: () => getNotesNews(),
  head: () => ({ meta: [{ title: 'New in notes · Nocha' }] }),
  component: NotesNews,
})

function NotesNews() {
  const router = useRouter()
  const loaded: NewRun[] = Route.useLoaderData()
  const pass = useCardsPass('/notes-news', loaded)
  const { cards, card, i } = pass

  useEffect(() => {
    if (card) return
    if (cards.length === 0) toast('Nothing new in notes')
    else
      toast("You're all caught up on notes", {
        description: `${pass.marked} of ${cards.length} marked seen`,
        action: pass.undoInToast(),
      })
    goBack(router, 'arrow')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the cards run out
  }, [card])

  // Each in the version on its card: one changed since stays new.
  const markSeen = (runs: NewRun[], couldnt: string) => async (undoKey: string) => {
    try {
      const r = await enqueue({ kind: 'notes-seen', notes: runs.flatMap((c) => c.notes.map((n) => ({ id: n.id, hash: n.hash }))), left: cards.length - pass.marked - runs.length, undoKey })
      if (r === 'queued') savedOffline('Marked seen on this device')
      return true
    } catch (e) {
      failed(e, couldnt)
      return false
    }
  }

  const markAll = () =>
    pass.all(async (undoKey) => {
      goBack(router, 'arrow') // at once: it's sent meanwhile
      if (!(await markSeen(cards.slice(i), "Couldn't mark all seen")(undoKey))) return
      toast('All marked seen', { action: pass.undoInToast(undoKey) })
    })

  if (!card) return null
  return (
    <CardsPage
      title="New in notes"
      at={i}
      startAt={pass.startAt}
      onUndo={pass.undo}
      extra={
        <>
          <span className="text-sm text-muted-foreground tabular-nums">
            {i + 1} of {cards.length}
          </span>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={markAll}>
            Mark all seen
          </Button>
        </>
      }
      actions={
        <>
          <Button variant="outline" size="lg" className="flex-1" onClick={() => pass.next()}>
            Keep unseen
          </Button>
          <Button size="lg" className="flex-1" onClick={() => pass.next(markSeen([card], "Couldn't mark it seen"))}>
            Mark seen <Check />
          </Button>
        </>
      }
    >
      <RunCard card={card} onLeave={pass.leave} />
    </CardsPage>
  )
}

/** "🗒 Daily review" → 🗒 for the tile; a writer without an emoji gets 📝. */
const iconOf = (who: string) => who.match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0] ?? '📝'

/** One run's notes: who, how, when; each note with the lines added since I saw it. `onLeave`: a note is opened. */
function RunCard({ card, onLeave }: { card: NewRun; onLeave: () => void }) {
  const menus = useAllNotes()
  const [now] = useState(() => Date.now())
  const icon = iconOf(card.who)
  const name = card.who.startsWith(icon) ? card.who.slice(icon.length).trim() : card.who
  const folders = [...new Set(card.notes.map((n) => n.folder || 'Notes'))]
  return (
    <>
      <div className="flex items-center gap-3 px-4 pt-4 pb-1 md:px-5">
        <IconTile icon={icon} seed={`run:${name}`} />
        <div>
          <div className="text-lg font-title">{name}</div>
          {/* "5m ago" may have moved on since Nocha made the page: no hydration error for that. */}
          <div suppressHydrationWarning className="text-sm text-muted-foreground">
            {[card.how, fromNow(card.at, now), `${card.notes.length} ${card.notes.length === 1 ? 'note' : 'notes'} in ${folders.join(', ')}`]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-4 pt-3 md:px-5">
        {card.notes.map((n) => (
          <article key={n.id} className="rounded-lg border p-3">
            <NoteMenu<HTMLDivElement> note={n} notes={menus}>
              {(ref, menuOpen) => (
                <div ref={ref} data-menu={menuOpen ? '' : undefined} className={`${heldRow} -mx-1 rounded-md px-1`}>
                  <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} onClick={onLeave} className="font-medium hover:underline underline-offset-4">
                    {n.title}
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
    </>
  )
}
