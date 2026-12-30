// Under a note's "Linked from": the notes that say its name without a link to it, each line with a button that links it.
// Looked for only when opened: it reads the notes that may.
import { Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import { getUnlinked, linkUnlinked, undoLinkUnlinked } from '#/functions/notes'
import type { NoteView } from '#/functions/notes'
import { inPane, useOpenNote } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { failed } from '#/lib/notice'
import { noteName } from '#/lib/post-title'
import { aliasesOf } from '#/lib/properties'
import { namesToFind } from '#/lib/unlinked'
import { isWide } from '#/lib/viewport'

type Found = Awaited<ReturnType<typeof getUnlinked>>
type Line = Found['notes'][number]['lines'][number]

export function UnlinkedMentions({ note }: { note: Pick<NoteView, 'id' | 'title' | 'body'> }) {
  const router = useRouter()
  const open = useOpenNote()
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  if (!namesToFind(note.title, aliasesOf(note.body)).length) return null

  const look = () => getUnlinked({ data: note.id }).then(setFound, failed)
  // The list again, and "Linked from" over it.
  const again = () => Promise.all([look(), router.invalidate()])
  const link = async (from: string, l: Line) => {
    setBusy(true)
    try {
      const r = await linkUnlinked({ data: { id: note.id, from, line: l.line, raw: l.raw } })
      if (!r.ok) toast.error(r.error)
      else
        toast(`Linked in ${noteName(from.slice(from.lastIndexOf('/') + 1))}`, {
          action: {
            label: 'Undo',
            onClick: () =>
              void undoLinkUnlinked({ data: { from, line: r.line, raw: r.now, was: l.raw } }).then((u) => {
                if (!u.ok) toast.error(u.error)
                return again()
              }, failed),
          },
        })
      await again()
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="mt-3 border-t pt-3" onToggle={(e) => e.currentTarget.open && void look()}>
      <summary className="cursor-pointer text-xs font-semibold text-muted-foreground select-none">Mentioned without a link{found && ` (${found.notes.length}${found.more ? '+' : ''})`}</summary>
      {found?.notes.length === 0 && <p className="mt-1 text-sm text-muted-foreground">No other note says its name without linking to it.</p>}
      {found?.notes.map((n) => (
        <div key={n.id} className="mt-2">
          <Link
            to="/notes/$"
            params={{ _splat: noteSlug(n.id) }}
            search={{}}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(isWide() || inPane(e))) return
              e.preventDefault()
              open(noteSlug(n.id), e)
            }}
            className="flex items-baseline gap-2 hover:underline"
          >
            <span className="truncate text-sm font-medium">{noteName(n.title)}</span>
            {n.folder && <span className="truncate text-xs text-muted-foreground">{n.folder}</span>}
          </Link>
          <ul className="mt-0.5 flex flex-col gap-1 border-l-2 border-primary/20 pl-2.5 text-sm">
            {n.lines.map((l) => (
              <li key={l.line} className="flex items-start gap-2">
                <span className="line-clamp-3 min-w-0 flex-1 break-words">
                  {l.before}
                  <b className="font-semibold">{l.name}</b>
                  {l.after}
                </span>
                {l.can && (
                  <Button size="sm" variant="outline" disabled={busy} aria-label={`Link ${l.name || note.title} in ${noteName(n.title)}`} onClick={() => void link(n.id, l)}>
                    Link
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {found?.more && <p className="mt-2 text-xs text-muted-foreground">The newest are shown.</p>}
    </details>
  )
}
