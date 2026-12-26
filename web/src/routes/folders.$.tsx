import { Link, createFileRoute, useLoaderData, useNavigate } from '@tanstack/react-router'
import { FilePlus, FolderOpen, FolderPlus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { FolderPath } from '#/components/FolderPath'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { SmallTabs } from '#/components/SmallTabs'
import { LookAround } from '#/components/LookAround'
import { StarButton, parentOf, useNotes } from '#/components/note-actions'
import { FolderRow, NoteRow, noteRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import { getFolder } from '#/functions/notes'
import type { FolderSort, FolderView } from '#/functions/notes'
import { didExplore } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'
import { namesUnder } from '#/lib/find-names'
import { noteSlug } from '#/lib/note-links'

// The notes explorer, a folder at a time: /folders/projects/nocha (as a note's address: lower case, dashes
// for spaces); /folders is the top, which All notes in the side panel opens. The folders in it, then its notes,
// each with its first line and when it changed, and its menu (⋯, a long-press or a right-click: rename, move,
// star, delete). The box finds notes and folders by name, anywhere inside (?q=, so Back comes to it as it was).
// ?sort=name: by name, not last changed; it stays on while going from folder to folder. ↑/↓ move through the rows.
export const Route = createFileRoute('/folders/$')({
  validateSearch: (s: Record<string, unknown>): { sort?: FolderSort; q?: string } => ({
    ...(s.sort === 'name' ? { sort: 'name' as const } : {}),
    ...(s.q !== undefined && s.q !== '' ? { q: String(s.q).slice(0, 200) } : {}),
  }),
  loaderDeps: ({ search }) => ({ sort: search.sort }),
  loader: ({ params, deps }) => getFolder({ data: { slug: params._splat ?? '', sort: deps.sort } }),
  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.path ? `${loaderData.name} · Notes · Nocha` : 'All notes · Nocha' }] }),
  component: FolderPage,
})

const SORTS: Record<FolderSort, string> = { changed: 'Last changed', name: 'Name' }
/** The box lists this many notes at most: more letters find the rest. */
const FOUND = 100

function FolderPage() {
  const view = Route.useLoaderData()
  if (!view)
    return (
      <div>
        <PaneHeader title="Folder" />
        <Empty>There’s no folder at this address.</Empty>
      </div>
    )
  // Keyed by the folder, so the box starts empty in each.
  return <Explorer key={view.path} view={view} />
}

/** ↑/↓: from the box or a row to the row above or below. */
function onArrows(e: React.KeyboardEvent<HTMLElement>) {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey || e.altKey) return
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
  const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]
  if (!stops.includes(document.activeElement as HTMLElement) || !next) return
  e.preventDefault()
  next.focus()
}

function Explorer({ view }: { view: FolderView }) {
  const { sort, q: asked = '' } = Route.useSearch()
  const navigate = useNavigate()
  const { notesTree, stars } = useLoaderData({ from: '__root__' })
  const menus = useNotes(notesTree, stars)
  const { path, name, channel, folders, notes, total } = view
  const parent = parentOf(path)
  const [q, setQ] = useState(asked)
  const found = useMemo(() => (q.trim() ? namesUnder(path, q, notesTree) : null), [q, path, notesTree])

  // What's typed goes in the address a moment later.
  useEffect(() => {
    if (q === asked) return
    const t = setTimeout(() => void navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: { sort, q: q || undefined }, replace: true }), 300)
    return () => clearTimeout(t)
  }, [q, asked, path, sort, navigate])

  // Look around's parts, while it asks for them (components/LookAround.tsx).
  const setup = useLoaderData({ from: '__root__', select: (d) => d.setup })
  const asks = (part: 'open' | 'find') => setup.left.includes('explore') && !setup.did.includes(part)
  const asksOpen = asks('open')
  const foundOne = asks('find') && q.trim().length > 1 && !!found?.notes.length
  useEffect(() => {
    if (asksOpen) void didExplore({ data: 'open' }).catch(() => {})
  }, [asksOpen])
  useEffect(() => {
    if (foundOne) void didExplore({ data: 'find' }).catch(() => {})
  }, [foundOne])

  /** Where a found one is, from here. */
  const from = (folder: string) => (folder === path ? undefined : path ? folder.slice(path.length + 1) : folder)

  return (
    <div>
      <PaneHeader title={path ? name : 'All notes'} icon={<FolderOpen className="size-5 shrink-0 text-muted-foreground" />}>
        {channel && (
          <Link {...channelLink(channel)} className="max-w-32 truncate text-sm text-muted-foreground hover:text-foreground">
            #{channel}
          </Link>
        )}
        {path && <StarButton kind="folder" id={path} name={name} actions={menus.actions} />}
        <Button size="icon-sm" variant="ghost" title="New folder here" aria-label="New folder here" onClick={() => menus.actions.newFolder(path)}>
          <FolderPlus />
        </Button>
        <Button size="icon-sm" variant="ghost" title="New note here" aria-label="New note here" onClick={() => menus.actions.newNote(path)}>
          <FilePlus />
        </Button>
      </PaneHeader>
      <div onKeyDown={onArrows} className="mx-auto max-w-3xl px-2 pt-3 pb-28 md:px-6">
        <LookAround step="explore" className="mx-2 mb-3" />
        <input
          data-row
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          placeholder={path ? `Find in ${name}` : 'Find a note or folder'}
          aria-label="Find by name"
          autoComplete="off"
          enterKeyHint="search"
          className="field mx-2 mb-2 h-9 w-[calc(100%-1rem)] px-3 text-base max-md:h-11 md:text-sm"
        />
        {(path || (!found && notes.length > 1)) && (
        <div className="mb-1 flex min-h-9 items-center justify-between gap-3 px-2">
          <div className="flex min-w-0 flex-1 items-center text-xs text-muted-foreground">
            {path && (
              <Link to="/folders/$" params={{ _splat: '' }} search={{ sort }} className="shrink-0 hover:text-foreground hover:underline">
                All notes
              </Link>
            )}
            {parent && (
              <>
                <span className="shrink-0 px-1 opacity-60">/</span>
                <FolderPath folder={parent} sort={sort} />
              </>
            )}
          </div>
          {!found && notes.length > 1 && (
            <SmallTabs
              label="Order"
              tabs={SORTS}
              value={sort ?? 'changed'}
              onPick={(s) => void navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: s === 'name' ? { sort: s } : {}, replace: true })}
              className="shrink-0"
            />
          )}
        </div>
        )}
        {found ? (
          <>
            {found.folders.map((f) => (
              <FolderRow key={f} path={f} where={from(parentOf(f))} count={menus.actions.countIn(f)} sort={sort} menus={menus} />
            ))}
            {found.notes.slice(0, FOUND).map((n) => (
              <NoteRow key={n.id} note={n} aside={from(n.folder)} menus={menus} />
            ))}
            {found.notes.length > FOUND && <p className="px-2 py-3 text-xs text-muted-foreground">The first {FOUND} of {found.notes.length}. Type more to narrow it down.</p>}
            {!found.folders.length && !found.notes.length && <Empty>Nothing here by that name.</Empty>}
            <p className="px-2 py-3 text-xs text-muted-foreground">
              By name only.{' '}
              <Link to="/search" search={{ q: path ? `in:"${path}" ${q.trim()}` : q.trim() }} className="text-primary underline">
                Search inside the notes
              </Link>
            </p>
          </>
        ) : (
          <>
            {folders.map((f) => (
              <FolderRow key={f.path} path={f.path} count={f.count} sort={sort} menus={menus} />
            ))}
            {folders.length > 0 && notes.length > 0 && <hr className="mx-2 my-2" />}
            {notes.map((n) => (
              <NoteRow key={n.id} note={n} aside={n.when} excerpt={n.excerpt} menus={menus} />
            ))}
            {total > notes.length && (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                The first {notes.length} of {total}. Find the others by name, above.
              </p>
            )}
            {!folders.length && !notes.length && <Empty>Nothing in this folder yet.</Empty>}
            {!path && (
              <Link to="/trash" data-row className={`${noteRow} mt-2 items-center gap-2 px-2 py-2 text-sm text-muted-foreground`}>
                <Trash2 className="size-4 shrink-0" />
                Trash
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  )
}
