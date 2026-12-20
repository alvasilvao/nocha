import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getNotesNews } from '#/functions/nocha'
import type { NewRun } from '#/functions/nocha'
import { noteSlug } from '#/lib/note-links'
import { fromNow } from '#/lib/dates'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { goBack } from '#/lib/page-transition'

// New in notes: notes someone else changed since I saw them (server/notes-new.server.ts), a card per
// run: a job's run or its after, a reply, Claude, a stretch of edits outside Nocha. What a channel's
// post already says isn't here, nor Archive/. "Mark seen" or "Keep unseen" moves on to the next, as
// Catch up does for posts; "Mark all seen", every note on every card.
export const Route = createFileRoute('/notes-news')({
  loader: () => getNotesNews(),
  head: () => ({ meta: [{ title: 'New in notes · Nocha' }] }),
  component: NotesNews,
})

function NotesNews() {
  const router = useRouter()
  // A snapshot for this pass: live updates mustn't reshuffle the cards under your thumb.
  const loaded: NewRun[] = Route.useLoaderData()
  const [cards] = useState(loaded)
  const [i, setI] = useState(0)
  const [seen, setSeen] = useState(0)
  const card = cards[i]

  useEffect(() => {
    if (card) return
    if (cards.length === 0) toast('Nothing new in notes')
    else toast("You're all caught up on notes", { description: `${seen} of ${cards.length} marked seen` })
    goBack(router, 'arrow')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the cards run out
  }, [card])

  useEffect(() => {
    window.scrollTo(0, 0)
    document.getElementById('pane')?.scrollTo(0, 0)
  }, [i])

  // Each in the version on its card: one changed since stays new.
  const markSeen = async (notes: { id: string; hash: string }[]) => {
    const r = await enqueue({ kind: 'notes-seen', notes })
    if (r === 'queued') savedOffline('Marked seen on this device')
  }

  const next = async (mark: boolean) => {
    if (mark && card) {
      try {
        await markSeen(card.notes.map((n) => ({ id: n.id, hash: n.hash })))
      } catch (e) {
        return failed(e, "Couldn't mark it seen")
      }
      setSeen((n) => n + 1)
    }
    setI((n) => n + 1)
  }

  const markAll = async () => {
    try {
      await markSeen(cards.slice(i).flatMap((c) => c.notes.map((n) => ({ id: n.id, hash: n.hash }))))
    } catch (e) {
      return failed(e, "Couldn't mark all seen")
    }
    toast('All marked seen')
    goBack(router, 'arrow')
  }

  return (
    <div>
      <PaneHeader title="New in notes">
        {card && (
          <>
            <span className="text-sm text-muted-foreground tabular-nums">
              {i + 1} of {cards.length}
            </span>
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={markAll}>
              Mark all seen
            </Button>
          </>
        )}
      </PaneHeader>

      {card ? (
        <>
          <RunCard card={card} />
          <div className="fixed inset-x-0 bottom-0 z-10 flex gap-2.5 border-t bg-background/90 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-md md:right-3 md:bottom-3 md:left-[calc(4.5rem+280px)] md:rounded-b-lg">
            <Button variant="outline" size="lg" className="flex-1" onClick={() => next(false)}>
              Keep unseen
            </Button>
            <Button size="lg" className="flex-1" onClick={() => next(true)}>
              Mark seen <Check />
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/** "🗒 Daily review" → 🗒 for the tile; a writer without an emoji gets 📝. */
const iconOf = (who: string) => who.match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0] ?? '📝'

/** One run's notes: who, how, when; each note with the lines added since I saw it. */
function RunCard({ card }: { card: NewRun }) {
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
          <div className="text-sm text-muted-foreground">
            {[card.how, fromNow(card.at, now), `${card.notes.length} ${card.notes.length === 1 ? 'note' : 'notes'} in ${folders.join(', ')}`]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-4 pt-3 pb-32 md:px-5">
        {card.notes.map((n) => (
          <article key={n.id} className="rounded-lg border p-3">
            <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} className="font-medium hover:underline underline-offset-4">
              {n.title}
            </Link>
            {n.folder && <span className="ml-2 text-xs text-muted-foreground">{n.folder}</span>}
            <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
              {n.changes.slice(0, 3).map((c) => (
                <li key={c.id}>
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
