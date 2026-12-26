// A folder's and a note's row on the notes pages (routes/folders.$.tsx, routes/starred.tsx): its star, and its menu (⋯).
import { Link } from '@tanstack/react-router'
import { FileText, Folder, Hash } from 'lucide-react'
import { NoteListLink } from '#/components/NoteListLink'
import { FolderMenu, NoteMenu, StarButton } from '#/components/note-actions'
import type { Notes } from '#/components/note-actions'
import type { FolderSort } from '#/functions/notes'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'

export const noteRow =
  'flex rounded-md transition-colors outline-none select-none [-webkit-touch-callout:none] hover:bg-muted/50 focus-within:bg-muted/50 focus-visible:bg-muted/50 data-[menu]:bg-muted/50 data-[pressed]:bg-muted/50 data-[open]:bg-primary/10'
const link = 'flex min-w-0 flex-1 px-2 py-2 outline-none'

export function FolderRow({ path, where, count, sort, menus }: { path: string; where?: string; count: number; sort?: FolderSort; menus: Notes }) {
  const name = path.split('/').pop()!
  return (
    <FolderMenu<HTMLDivElement> folder={{ name, path }} notes={menus}>
      {(ref, menuOpen, more) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} className={`${noteRow} items-center pr-1`}>
          <Link to="/folders/$" params={{ _splat: noteSlug(path) }} search={(s) => ({ side: s.side, sort })} data-row className={`${link} items-center gap-2 text-sm`}>
            {menus.channels.has(path) ? (
              <Hash className="size-4 shrink-0 text-muted-foreground" aria-label="Channel" />
            ) : (
              <Folder className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate font-medium">{name}</span>
            {where && <span className="truncate text-xs text-muted-foreground">{where}</span>}
            <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {count} {count === 1 ? 'note' : 'notes'}
            </span>
          </Link>
          <StarButton kind="folder" id={path} name={name} actions={menus.actions} />
          {more}
        </div>
      )}
    </FolderMenu>
  )
}

export function NoteRow({ note, aside, excerpt, menus }: { note: NoteRef; aside?: string; excerpt?: string; menus: Notes }) {
  return (
    <NoteMenu<HTMLDivElement> note={note} notes={menus}>
      {(ref, menuOpen, more) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} data-open={menus.beside === note.id ? '' : undefined} className={`${noteRow} items-center pr-1`}>
          <NoteListLink id={note.id} post={menus.tree.posts[note.id]} data-row className={`${link} gap-2`}>
            <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-baseline gap-2">
                <span className="truncate text-sm font-medium">{note.title}</span>
                {aside && <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{aside}</span>}
              </span>
              {excerpt && <span className="truncate text-xs text-muted-foreground">{excerpt}</span>}
            </span>
          </NoteListLink>
          <StarButton kind="note" id={note.id} name={note.title} actions={menus.actions} />
          {more}
        </div>
      )}
    </NoteMenu>
  )
}
