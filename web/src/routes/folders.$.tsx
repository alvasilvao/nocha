import { Link, createFileRoute, useLoaderData } from '@tanstack/react-router'
import { openNewProject } from '#/components/SectionDialogs'
import { Folders, FolderPlus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AllNotesMark } from '#/components/AllNotesMark'
import { Empty } from '#/components/PaneHeader'
import { FindBar, NotesBody, NotesHeader, PathLine, PathTitle, RowGroup, RowsNote, SortTabs, askedIn, useFindBox } from '#/components/NotesPage'
import { RECENT_TABS } from '#/components/RecentNotes'
import type { RecentTab } from '#/components/RecentNotes'
import { RecentFilter, RecentRows } from '#/components/RecentRows'
import { LookAround } from '#/components/LookAround'
import { PageMenu } from '#/components/RowMenu'
import { NotHere } from '#/components/PageNotice'
import { StarButton, parentOf, useNotes } from '#/components/note-actions'
import { FileRow, FolderRow, NoteRow, noteRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import { getFilesNamed, getFolder } from '#/functions/notes'
import type { FileRef, FolderSort, FolderView } from '#/functions/notes'
import { getRecent } from '#/functions/sidebar'
import type { RecentItem } from '#/functions/sidebar'
import { didExplore } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'
import { namesUnder } from '#/lib/find-names'
import { useChannelNamed } from '#/hooks/use-channel-named'

// The notes explorer, a folder at a time: /folders/projects/nocha (as a note's address: lower case, dashes
// for spaces); /folders is the top, which All notes in the side panel opens. Its path on top, then the folders in it, its notes and its files (pictures, PDFs),
// each with its first line and when it changed, and its menu (⋯, a long-press or a right-click: rename, move,
// star, delete). The box finds notes and folders by name, anywhere inside (?q=, so Back comes to it as it was).
// ?sort=name: by name, not last changed; it stays on while going from folder to folder. The top has no such choice:
// its own notes are by last changed. ?show=opened or updated: only the notes anywhere
// inside that I opened last, or that others changed last (components/RecentRows.tsx). ↑/↓ move through the rows. On a computer
// a note opens beside the list (components/NoteListLink.tsx).
export const Route = createFileRoute('/folders/$')({
  validateSearch: (s: Record<string, unknown>): { sort?: FolderSort; show?: RecentTab; q?: string } => ({
    ...(s.sort === 'name' ? { sort: 'name' as const } : {}),
    ...(s.show === 'opened' || s.show === 'updated' ? { show: s.show as RecentTab } : {}),
    ...askedIn(s),
  }),
  loaderDeps: ({ search }) => ({ sort: search.sort, show: search.show }),
  loader: async ({ params, deps }) => {
    const slug = params._splat ?? ''
    const [view, recent] = await Promise.all([
      getFolder({ data: { slug, sort: slug ? deps.sort : undefined } }),
      deps.show ? getRecent({ data: { list: deps.show, in: slug } }) : null,
    ])
    return view && { view, recent: recent && deps.show ? { ...recent, show: deps.show } : null }
  },
  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.view.path ? `${loaderData.view.name} · Notes · Nocha` : 'All notes · Nocha' }] }),
  component: FolderPage,
})

/** The box lists this many notes, and folders, at most: more letters find the rest. */
const FOUND = 100
const FOUND_FOLDERS = 50

function FolderPage() {
  const data = Route.useLoaderData()
  if (!data) return <NotHere what="folder" />
  return <Explorer {...data} />
}

/** The files by the name typed: asked of Nocha (the page has only the notes' names), a moment after the last letter. */
function useFilesNamed(path: string, q: string) {
  const [got, setGot] = useState<{ path: string; q: string; files: FileRef[] } | null>(null)
  const want = q.trim()
  useEffect(() => {
    if (!want) return
    let on = true
    const t = setTimeout(() => {
      getFilesNamed({ data: { path, q: want } }).then(
        (files) => on && setGot({ path, q: want, files }),
        () => on && setGot({ path, q: want, files: [] }), // offline: the notes are still found
      )
    }, 200)
    return () => {
      on = false
      clearTimeout(t)
    }
  }, [path, want])
  const here = got?.path === path && want ? got : null
  return { files: here?.files ?? [], asking: !!want && here?.q !== want }
}

/** `recent`: the notes it's filtered to, if it is. */
function Explorer({ view, recent }: { view: FolderView; recent: { show: RecentTab; items: RecentItem[]; today: string } | null }) {
  const channelNamed = useChannelNamed()
  const { sort, side, q: asked } = Route.useSearch()
  const { notesTree, stars } = useLoaderData({ from: '__root__' })
  const menus = useNotes(notesTree, stars)
  const { path, name, channel, folders, notes, total } = view
  // A copy this device kept from before files were listed has none.
  const files = view.files ?? []
  const totalFiles = view.totalFiles ?? 0
  const [q, setQ] = useFindBox(path, asked)
  const found = useMemo(() => (q.trim() && !recent ? namesUnder(path, q, notesTree) : null), [q, path, notesTree, recent])
  const named = useFilesNamed(path, recent ? '' : q)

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
      <NotesHeader title={<PathTitle of="folder" path={path} sort={sort} />} icon={<AllNotesMark className={path ? 'max-md:hidden' : undefined} />} menus={menus} folder={path}>
        {channel && (
          <Link {...channelLink(channel)} className="max-w-32 truncate text-sm text-muted-foreground hover:text-foreground">
            {channelNamed(channel)}
          </Link>
        )}
        {menus.canMakeProject(path) && (
          <Button size="icon-sm" variant="ghost" title="Create project from this folder" aria-label="Create project from this folder" onClick={() => openNewProject(path)}>
            <Folders />
          </Button>
        )}
        {path && <StarButton kind="folder" id={path} name={name} actions={menus.actions} />}
        <Button size="icon-sm" variant="ghost" title={path ? 'New folder here' : 'New folder'} aria-label={path ? 'New folder here' : 'New folder'} onClick={() => menus.actions.newFolder(path)}>
          <FolderPlus />
        </Button>
      </NotesHeader>
      <NotesBody>
        <LookAround step="explore" className="mx-2 mb-3" />
        <PathLine of="folder" path={path} sort={sort} />
        <FindBar q={q} setQ={setQ} placeholder={recent ? `Find in ${RECENT_TABS[recent.show]}` : path ? `Find in ${name}` : 'Find a note, folder or file'}>
          {path && <SortTabs sort={sort} hidden={!!found || !!recent} />}
        </FindBar>
        <RecentFilter show={recent?.show} top={!path} />
        {recent ? (
          <RecentRows key={`${recent.show}/${path}`} {...recent} path={path} q={q} side={side} menus={menus} />
        ) : found ? (
          <>
            <RowGroup
              name="Folders"
              items={found.folders.slice(0, FOUND_FOLDERS)}
              row={(f) => <FolderRow key={f} path={f} where={from(parentOf(f))} count={menus.actions.countIn(f)} sort={sort} menus={menus} />}
            />
            {found.folders.length > FOUND_FOLDERS && <RowsNote>The first {FOUND_FOLDERS} of {found.folders.length} folders. Type more to narrow it down.</RowsNote>}
            <RowGroup name="Notes" items={found.notes.slice(0, FOUND)} row={(n) => <NoteRow key={n.id} note={n} where={from(n.folder)} menus={menus} />} />
            {found.notes.length > FOUND && <RowsNote>The first {FOUND} of {found.notes.length} notes. Type more to narrow it down.</RowsNote>}
            <RowGroup name="Files" items={named.files} row={(f) => <FileRow key={f.path} file={f} where={from(f.folder)} menus={menus} />} />
            {!found.folders.length && !found.notes.length && !named.files.length && !named.asking && <Empty>Nothing here by that name.</Empty>}
            <RowsNote>
              By name only.{' '}
              <Link to="/search" search={{ q: path ? `in:"${path}" ${q.trim()}` : q.trim() }} className="text-primary underline">
                Search inside the notes
              </Link>
            </RowsNote>
          </>
        ) : (
          <>
            <RowGroup name="Folders" items={folders} row={(f) => <FolderRow key={f.path} path={f.path} count={f.count} files={f.files} sort={sort} menus={menus} />} />
            <RowGroup name="Notes" items={notes} row={(n) => <NoteRow key={n.id} note={n} when={n.when} lines={[n.excerpt]} menus={menus} />} />
            {total > notes.length && (
              <RowsNote>
                The first {notes.length} of {total}. Find the others by name, above.
              </RowsNote>
            )}
            <RowGroup name="Files" items={files} row={(f) => <FileRow key={f.path} file={f} menus={menus} />} />
            {totalFiles > files.length && (
              <RowsNote>
                The first {files.length} of {totalFiles} files. Find the others by name, above.
              </RowsNote>
            )}
            {!folders.length && !notes.length && !files.length && <Empty>Nothing in this folder yet.</Empty>}
            {!path && (
              <PageMenu title="Trash">
                {(ref, menuOpen) => (
                  <Link ref={ref} data-menu={menuOpen ? '' : undefined} to="/trash" data-row className={`${noteRow} mt-4 items-center gap-2 px-2 py-2 text-sm text-muted-foreground`}>
                    <Trash2 className="size-4 shrink-0" />
                    Trash
                  </Link>
                )}
              </PageMenu>
            )}
          </>
        )}
      </NotesBody>
    </div>
  )
}
