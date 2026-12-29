import { Link, createFileRoute, useLoaderData, useRouter } from '@tanstack/react-router'
import { CheckCheck, ChevronRight, NotebookPen } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { DayList } from '#/components/DayList'
import { IconTile } from '#/components/IconTile'
import { InboxRowBody, inboxIcon, inboxRow } from '#/components/InboxRow'
import { NoteListLink } from '#/components/NoteListLink'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { Button } from '#/components/ui/button'
import { getNotesNewsList } from '#/functions/catch-up'
import type { ListedNote, ListedRun } from '#/functions/catch-up'
import { changeKey } from '#/lib/change-key'
import { markAll } from '#/lib/mark-all'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, newNotesNow, noteUnseenNow, useOutbox } from '#/lib/outbox'
import { openOver } from '#/lib/overlay'
import { cn } from '#/lib/utils'
import { writerIcon, writerName } from '#/lib/writer'
import { useParts } from '#/styles'
import { noteName } from '#/lib/post-title'

// New in notes' list: every run that changed notes, by day, for 30 days, those with something I haven't
// seen bold with a dot (what's left out: server/notes-new.server.ts). A run of one note opens it; one of
// several unfolds to them. Opening a note marks it seen (NoteAbout.tsx); the button on a row
// marks the run's notes seen without opening them, with Undo. Seen is kept by note, not by run, so there's
// no Mark unseen. The button on top goes through what's new a run at a time (notes-news.tsx).
export const Route = createFileRoute('/notes-news_/all')({
  loader: () => getNotesNewsList(),
  head: () => ({ meta: [{ title: 'New in notes: all updates · Nocha' }] }),
  component: NotesNewsList,
})

async function markSeen(notes: ListedNote[]) {
  const undoKey = changeKey()
  try {
    const r = await enqueue({ kind: 'notes-seen', notes: notes.map((n) => ({ id: n.id, hash: n.hash })), undoKey })
    if (r === 'queued') return savedOffline('Marked seen on this device')
  } catch (e) {
    return failed(e, "Couldn't mark it seen")
  }
  const undo = async () => {
    try {
      if ((await enqueue({ kind: 'reads-undo', undoKey })) === 'queued') savedOffline('Undone on this device')
    } catch (e) {
      failed(e, "Couldn't undo")
    }
  }
  toast('Marked seen', { action: { label: 'Undo', onClick: () => void undo() } })
}

function NotesNewsList() {
  const { items, today } = Route.useLoaderData()
  const router = useRouter()
  const queued = useOutbox()
  const news = newNotesNow(useLoaderData({ from: '__root__', select: (d) => d.newNotes }), queued)
  const runs = items.map((r) => ({ ...r, notes: r.notes.map((n) => ({ ...n, unseen: noteUnseenNow(n, queued) })) }))
  return (
    <div>
      <PaneHeader title="New in notes" icon={<NotebookPen />}>
        {news > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => void markAll('notes')}>
            <CheckCheck /> Mark all seen
          </Button>
        )}
      </PaneHeader>
      <div className="page-column pb-[30vh]">
        {news > 0 && (
          <div className="flex px-4 pt-3">
            <Button asChild variant="outline" size="sm">
              <Link
                to="/notes-news"
                preload={false} // what's new as of the tap
                onClick={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                  e.preventDefault()
                  openOver(router, '/notes-news')
                }}
              >
                Go through {news} {news === 1 ? 'update' : 'updates'} <ChevronRight />
              </Link>
            </Button>
          </div>
        )}
        {items.length === 0 && <Empty>Nothing in the last 30 days. Notes changed by a job, an agent or another app show up here.</Empty>}
        <DayList items={runs} today={today} row={(r) => <Run key={r.id} run={r} />} />
      </div>
    </div>
  )
}

function Run({ run }: { run: ListedRun }) {
  const menus = useAllNotes()
  const [open, setOpen] = useState(false)
  const unseen = run.notes.filter((n) => n.unseen)
  const isNew = unseen.length > 0
  const one = run.notes.length === 1 ? run.notes[0] : null
  const body = (
    <InboxRowBody
      icon={<IconTile icon={writerIcon(run.who)} size="sm" className={inboxIcon} />}
      title={<>{writerName(run.who)} <span className="font-normal text-muted-foreground">·</span> {one ? noteName(one.title) : `${run.notes.length} notes`}</>}
      text={one ? one.summary : run.notes.map((n) => noteName(n.title)).join(', ')}
      meta={(run.how || !one) && <>{!one && <ChevronRight aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-90')} />}{run.how || (open ? 'Hide notes' : 'Show notes')}</>}
      time={run.time}
      isNew={isNew}
    />
  )
  const seen = isNew ? [{ label: 'Mark seen', icon: <CheckCheck />, onSelect: () => void markSeen(unseen) }] : []
  return (
    <div>
      <div className="relative">
        {one ? (
          <NoteMenu<HTMLDivElement> note={one} notes={menus}>
            {(ref, menuOpen) => (
              <div ref={ref} data-menu={menuOpen ? '' : undefined} className={heldRow}>
                <NoteListLink id={one.id} className={inboxRow}>{body}</NoteListLink>
              </div>
            )}
          </NoteMenu>
        ) : (
          <RowMenu<HTMLButtonElement> model={{ title: writerName(run.who), actions: [{ label: open ? 'Hide notes' : 'Show notes', icon: <ChevronRight />, onSelect: () => setOpen(!open) }, ...seen], remind: null }}>
            {(ref, menuOpen) => (
              <button ref={ref} type="button" data-menu={menuOpen ? '' : undefined} aria-expanded={open} onClick={() => setOpen(!open)} className={cn(inboxRow, 'w-full text-left')}>
                {body}
              </button>
            )}
          </RowMenu>
        )}
        {isNew && (
          <Button variant="ghost" size="icon-sm" aria-label="Mark seen" title="Mark seen" className="absolute right-2 bottom-1 text-muted-foreground" onClick={() => void markSeen(unseen)}>
            <CheckCheck />
          </Button>
        )}
      </div>
      {open && !one && (
        <ul className="pb-2">
          {run.notes.map((n) => (
            <li key={n.id}>
              <NoteRow note={n} menus={menus} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A note of an unfolded run, under the run's name. */
function NoteRow({ note, menus }: { note: ListedNote; menus: ReturnType<typeof useAllNotes> }) {
  const ui = useParts()
  return (
    <NoteMenu<HTMLDivElement> note={note} notes={menus}>
      {(ref, menuOpen) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'relative')}>
          <NoteListLink id={note.id} className="flex min-h-11 flex-col justify-center py-1.5 pr-4 pl-15 transition-colors hover:bg-accent/50">
            {note.unseen && <span role="img" aria-label="New" className={cn(ui.unreadDot, 'absolute top-1/2 left-11 size-2 -translate-y-1/2')} />}
            <span className={cn('truncate', note.unseen ? ui.unreadTitle : 'text-muted-foreground')}>{noteName(note.title)}</span>
            <span className="truncate text-xs text-muted-foreground">{[note.folder, note.summary].filter(Boolean).join(' · ')}</span>
          </NoteListLink>
        </div>
      )}
    </NoteMenu>
  )
}
