// A daily note opened on the calendar, whole: the same editor as its page, saving as it goes.
import { useRouter } from '@tanstack/react-router'
import { ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NoteBody, STATUS_TEXT, useNoteSession } from '#/components/NoteSession'
import { OpenLink } from '#/components/calendar/item-parts'
import type { CalItem } from '#/functions/calendar'
import { getNote } from '#/functions/notes'
import type { NoteView } from '#/functions/notes'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { longDay } from '#/lib/calendar'
import { plainLinks } from '#/lib/note-links'

export function NoteDetail({ item, onClose }: { item: CalItem; onClose: () => void }) {
  const slug = item.href!.replace(/^\/notes\//, '')
  const [note, setNote] = useState<NoteView | null | undefined>(undefined)
  useEffect(() => {
    let on = true
    getNote({ data: slug })
      .then((n) => on && setNote(n))
      .catch(() => on && setNote(null))
    return () => {
      on = false
    }
  }, [slug])
  if (note === undefined) return <Loader2 className="mx-auto my-8 size-5 animate-spin text-muted-foreground" />
  // Couldn't read it: the summary the calendar has, and the way to it.
  if (!note)
    return (
      <>
        <NoteHead item={item} />
        <p className="rounded-xl border bg-card p-3 text-[15px] leading-relaxed">{plainLinks(item.title)}</p>
        <OpenLink href={item.href!}>
          <ExternalLink className="size-3.5" />
          Open the note
        </OpenLink>
      </>
    )
  return <FullNote item={item} note={note} onClose={onClose} />
}

function FullNote({ item, note, onClose }: { item: CalItem; note: NoteView; onClose: () => void }) {
  const s = useNoteSession(note)
  useNoteOpened(note.id)
  const router = useRouter()
  // Closed: the calendar's summary and to-do counts catch up with what was written.
  useEffect(
    () => () => {
      void s.flush().then(() => router.invalidate())
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on closing: flush reads what's typed through refs, so the first one will do
    [],
  )
  return (
    <>
      <NoteHead item={item} status={STATUS_TEXT[s.status]} />
      <div className="-mx-1 min-h-[40vh]">
        <NoteBody s={s} autoFocus={false} onEscape={onClose} />
      </div>
      <OpenLink href={item.href!}>
        <ExternalLink className="size-3.5" />
        Open as the page
      </OpenLink>
    </>
  )
}

function NoteHead({ item, status }: { item: CalItem; status?: string }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h3 className="text-lg font-semibold">🗒 {longDay(item.day)}</h3>
        {item.sub && <p className="text-sm text-muted-foreground">{item.sub}</p>}
      </div>
      {status && <span className="shrink-0 pt-1.5 text-xs text-muted-foreground tabular-nums">{status}</span>}
    </div>
  )
}
