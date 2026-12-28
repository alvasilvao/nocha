// A tag's notes beside the page, on a computer: a #tag clicked in a text (hooks/use-open-note.ts), as ?side=tag:<tag>.
// The same rows as its page (routes/tags.$.tsx), by last change; a note or a nested tag opens here too, and ‹ steps back.
// "Open full" is the tag's page, with its box and order; ✕ or Esc closes it. The root layout (routes/__root.tsx) loads it.
import { useRouter } from '@tanstack/react-router'
import { Maximize2 } from 'lucide-react'
import { SideHeader } from '#/components/NoteSidePane'
import { NotesBody, RowGroup, RowsNote } from '#/components/NotesPage'
import { useAllNotes } from '#/components/note-actions'
import { NoteRow, TagRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import type { TagView } from '#/functions/notes'
import { useEscCloses } from '#/hooks/use-esc-closes'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { closeSide } from '#/lib/note-list'
import { tagPath } from '#/lib/tags'

export function TagSide({ view, away }: { view: TagView | null; away?: boolean }) {
  const router = useRouter()
  useEscCloses()
  const full = view && (
    <Button size="sm" variant="ghost" onClick={() => router.history.push(tagPath(view.tag))} title="Open as the page" className="text-muted-foreground">
      <Maximize2 className="size-3.5" /> Open full
    </Button>
  )
  return (
    <aside
      {...{ [SIDE_PANE_ATTR]: '' }}
      aria-label="Tag beside the page"
      className="split-scroll hidden min-h-0 flex-col border-l [--pane-header:var(--page-head)] lg:col-start-2 lg:flex lg:h-full lg:overflow-y-auto"
    >
      <SideHeader title={view ? `#${view.tag}` : 'Tag'} onClose={() => closeSide(router)} full={full} />
      {view ? (
        <TagNotes view={view} />
      ) : (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">{away ? 'This tag’s notes aren’t saved on this device yet. They open once Nocha answers.' : 'That isn’t a tag.'}</p>
      )}
    </aside>
  )
}

function TagNotes({ view: { tag, nested, notes, total } }: { view: TagView }) {
  const menus = useAllNotes()
  const inside = (t: string) => t.slice(tag.length + 1)
  const tags = nested.filter((t) => !inside(t.tag).includes('/'))
  return (
    <NotesBody>
      <RowGroup name="Tags inside" items={tags} row={(t) => <TagRow key={t.tag} tag={t.tag} name={inside(t.tag)} count={t.count} />} />
      <RowGroup name="Notes" items={notes} row={(n) => <NoteRow key={n.id} note={n} when={n.when} where={n.folder} lines={n.lines.length ? n.lines : [n.excerpt]} wrap menus={menus} />} />
      {!tags.length && !notes.length && <p className="px-5 py-10 text-center text-sm text-muted-foreground">No notes have #{tag} any more.</p>}
      {total > notes.length && (
        <RowsNote>
          The first {notes.length} of {total}.
        </RowsNote>
      )}
    </NotesBody>
  )
}
