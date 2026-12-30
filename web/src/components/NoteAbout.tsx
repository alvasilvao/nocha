// What a note's page, and the pane beside a page, say about it around its text: what's new in it since my last visit, the notes
// linking to it (they open beside it, or in the pane they're in), and who changed it.
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { markNotesSeen } from '#/functions/notes'
import { aside } from '#/lib/server-fetch'
import type { NoteView } from '#/functions/notes'
import { heldRow } from '#/components/RowMenu'
import { UnlinkedMentions } from '#/components/UnlinkedMentions'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { inPane, useOpenNote } from '#/hooks/use-open-note'
import { sinceThen, whenAt } from '#/lib/dates'
import { noteSlug } from '#/lib/note-links'
import { cn } from '#/lib/utils'
import { isWide } from '#/lib/viewport'
import { noteName } from '#/lib/post-title'

type Existing = NoteView

/** What's new since my last visit, and what hides it. Marks the note seen. */
export function useNews(note: Existing) {
  // As it was when I arrived (live reloads don't take it away), and
  // I've seen it now: on arrival and again on leaving (whatever came in while it was open).
  const [news, setNews] = useState(note.news)
  // The version on screen (live reloads bring a newer one): seen is that one, not what's on disk by then.
  const shown = useRef(note.hash)
  shown.current = note.hash
  useEffect(() => {
    setNews(note.news)
    const seen = () => void markNotesSeen({ data: { notes: [{ id: note.id, hash: shown.current }], opened: true }, fetch: aside }).catch(() => {})
    seen()
    return seen
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per note, not per reload of the same one
  }, [note.id])
  return [news, () => setNews(null)] as const
}

/** Someone else changed this note since my last visit: who, and the lines they added. */
export function News({ news, onClose }: { news: NonNullable<Existing['news']>; onClose: () => void }) {
  const who = [...new Set(news.changes.map((c) => c.who))].join(', ')
  return (
    <aside className="mb-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <div className="flex items-start gap-2">
        <p className="flex-1">
          <span className="font-medium">New since your last visit</span>
          <span className="text-muted-foreground"> · {who}</span>
        </p>
        <button type="button" onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
          Hide
        </button>
      </div>
      {news.added.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-0.5 border-l-2 border-primary/40 pl-2.5">
          {news.added.map((l, i) => (
            <li key={i} className="line-clamp-2 whitespace-pre-wrap">
              {l}
            </li>
          ))}
        </ul>
      )}
      {(news.more > 0 || news.removed > 0) && (
        <p className="mt-1 text-xs text-muted-foreground">
          {[news.more > 0 && `${news.more} more new ${news.more === 1 ? 'line' : 'lines'}`, news.removed > 0 && `${news.removed} ${news.removed === 1 ? 'line' : 'lines'} removed`]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </aside>
  )
}

/** Who changed this note, newest first: the last change shown, the rest on a tap. */
export function Changes({ note }: { note: Existing }) {
  if (!note.changes?.length) return null
  const line = (c: Existing['changes'][number]) => (
    <>
      <span className="font-medium text-foreground">{c.who}</span>
      {c.how && <span> · {c.how}</span>}
      <span> · {c.summary}</span>
      <span title={whenAt(c.at)} suppressHydrationWarning>
        {' '}
        · {sinceThen(c.at)}
      </span>
    </>
  )
  const [last, ...rest] = note.changes
  return (
    <section className="mt-4 border-t pt-3 text-xs text-muted-foreground">
      <h3 className="mb-1 font-semibold">Changes</h3>
      <p>{line(last)}</p>
      {rest.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer select-none">Earlier ({rest.length})</summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {rest.map((c) => (
              <li key={c.id}>{line(c)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

export function Backlinks({ note }: { note: Existing }) {
  return (
    <>
      {note.backlinks.length > 0 && <LinkedFrom note={note} />}
      <UnlinkedMentions key={note.id} note={note} />
    </>
  )
}

function LinkedFrom({ note }: { note: Existing }) {
  const open = useOpenNote()
  const menus = useAllNotes()
  return (
    <section className="border-t pt-3">
      <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
        Linked from ({note.backlinks.length})
      </h3>
      <div className="-mx-2">
        {note.backlinks.map((n) => (
          <NoteMenu<HTMLAnchorElement> key={n.id} note={n} notes={menus}>
          {(ref, menuOpen) => (
          <Link
            ref={ref}
            data-menu={menuOpen ? '' : undefined}
            to="/notes/$"
            params={{ _splat: noteSlug(n.id) }}
            search={{}}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(isWide() || inPane(e))) return
              e.preventDefault()
              open(noteSlug(n.id), e)
            }}
            className={cn(heldRow, 'flex flex-col rounded-md px-2 py-1.5 transition-colors hover:bg-muted/50')}
          >
            <span className="flex items-baseline gap-2">
              <span className="truncate text-sm font-medium">{noteName(n.title)}</span>
              {n.folder && <span className="truncate text-xs text-muted-foreground">{n.folder}</span>}
            </span>
            {/* The lines that link here (what that day's note said about this one), else the note's first line. */}
            {n.lines.length > 0 ? (
              <ul className="mt-0.5 flex flex-col gap-0.5 border-l-2 border-primary/20 pl-2.5 text-sm">
                {n.lines.map((l, i) => (
                  <li key={i} className="line-clamp-3">
                    {l}
                  </li>
                ))}
              </ul>
            ) : (
              n.excerpt && <span className="truncate text-xs text-muted-foreground">{n.excerpt}</span>
            )}
          </Link>
          )}
          </NoteMenu>
        ))}
      </div>
    </section>
  )
}
