import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ArrowUpDown } from 'lucide-react'
import { StarredMark } from '#/components/place-marks'
import { NoteSign } from '#/components/NoteSign'
import { FolderMark } from '#/components/FolderMark'
import { useMemo, useState } from 'react'
import { FindBar, NotesBody, NotesHeader, RowGroup, askedIn, useFindBox } from '#/components/NotesPage'
import { Empty } from '#/components/PaneHeader'
import { ReorderList } from '#/components/ReorderList'
import { SmallTabs } from '#/components/SmallTabs'
import { parentOf, useAllNotes } from '#/components/note-actions'
import { FolderRow, NoteRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import { getStarredLines, orderStars } from '#/functions/sidebar'
import type { StarKind } from '#/functions/sidebar'
import { nameHas } from '#/lib/find-names'
import { failed } from '#/lib/notice'
import { findable, noteName } from '#/lib/post-title'

// The notes and folders I starred: folders first, each in the order dragged (Edit order), or
// by name (?sort=name). Starred channels are in the side panel. Which ones comes with the root (its stars and the notes
// tree); what's loaded is when each note changed, and its first line.
export const Route = createFileRoute('/starred')({
  validateSearch: (s: Record<string, unknown>): { sort?: 'name'; q?: string } => ({ ...(s.sort === 'name' ? { sort: 'name' as const } : {}), ...askedIn(s) }),
  loader: () => getStarredLines(),
  head: () => ({ meta: [{ title: 'Starred · Nocha' }] }),
  component: StarredPage,
})

const ORDERS = { mine: 'My order', name: 'Name' }
const nameOf = (path: string) => path.split('/').pop()!

function StarredPage() {
  const lines = Route.useLoaderData()
  const { sort, q: asked } = Route.useSearch()
  const [q, setQ] = useFindBox('starred', asked)
  const navigate = useNavigate()
  const router = useRouter()
  const menus = useAllNotes()
  const { tree: notesTree, stars } = menus
  const [editing, setEditing] = useState(false)
  // Leaving out what's gone since (a note deleted outside Nocha, say).
  const { folders, notes } = useMemo(() => {
    const known = new Set(notesTree.folders)
    const byId = new Map(notesTree.notes.map((n) => [n.id, n]))
    return {
      folders: stars.flatMap((s) => (s.kind === 'folder' && known.has(s.ref) ? [s.ref] : [])),
      notes: stars.flatMap((s) => (s.kind === 'note' ? (byId.get(s.ref) ?? []) : [])),
    }
  }, [stars, notesTree])
  const none = !folders.length && !notes.length
  const canEdit = sort !== 'name' && (folders.length > 1 || notes.length > 1)
  const shown = <T,>(list: T[], name: (x: T) => string) => {
    const found = list.filter((x) => nameHas(q)(name(x)))
    return sort === 'name' ? found.sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true, sensitivity: 'base' })) : found
  }
  const folderItems = useMemo(() => folders.map((f) => ({ id: f, label: nameOf(f), icon: <FolderMark /> })), [folders])
  const noteItems = useMemo(() => notes.map((n) => ({ id: n.id, label: noteName(n.title), icon: <NoteSign id={n.id} /> })), [notes])

  const save = async (kind: StarKind, refs: string[]) => {
    try {
      await orderStars({ data: refs.map((ref) => ({ kind, ref })) })
    } catch (e) {
      failed(e, "Couldn't save the order")
    }
    await router.invalidate()
  }

  return (
    <div>
      <NotesHeader title="Starred" icon={<StarredMark />} menus={menus}>
        {editing && canEdit ? (
          <Button size="sm" variant="ghost" className="font-semibold" onClick={() => setEditing(false)}>
            Done
          </Button>
        ) : (
          canEdit && (
            <Button size="icon-sm" variant="ghost" title="Edit order" aria-label="Edit order" onClick={() => setEditing(true)}>
              <ArrowUpDown />
            </Button>
          )
        )}
      </NotesHeader>
      <NotesBody>
        {editing && canEdit ? (
          <div className="flex flex-col gap-4 px-2">
            {folders.length > 0 && <ReorderList look="card" items={folderItems} onMove={(refs) => void save('folder', refs)} />}
            {notes.length > 0 && <ReorderList look="card" items={noteItems} onMove={(refs) => void save('note', refs)} />}
          </div>
        ) : (
          <>
            <FindBar q={q} setQ={setQ} placeholder="Find in Starred">
              <SmallTabs
                label="Order"
                tabs={ORDERS}
                value={sort ?? 'mine'}
                onPick={(t) => void navigate({ to: '/starred', search: (s) => ({ ...s, sort: t === 'name' ? t : undefined }), state: true, replace: true })}
                className="shrink-0"
              />
            </FindBar>
            <RowGroup
              name="Folders"
              items={shown(folders, nameOf)}
              row={(f) => <FolderRow key={f} path={f} where={parentOf(f)} count={menus.actions.countIn(f)} menus={menus} />}
            />
            <RowGroup
              name="Notes"
              items={shown(notes, (n) => findable(n.title))}
              row={(n) => <NoteRow key={n.id} note={n} when={lines[n.id]?.when} where={n.folder} lines={[lines[n.id]?.excerpt ?? '']} menus={menus} />}
            />
            {none ? (
              <Empty>Nothing starred yet. Tap the star on a note or folder to keep it here.</Empty>
            ) : (
              !shown(folders, nameOf).length && !shown(notes, (n) => findable(n.title)).length && <Empty>Nothing here by that name.</Empty>
            )}
          </>
        )}
      </NotesBody>
    </div>
  )
}
