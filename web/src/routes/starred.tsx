import { createFileRoute, useLoaderData, useRouter } from '@tanstack/react-router'
import { ArrowUpDown, FileText, Folder, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { ReorderList } from '#/components/ReorderList'
import { useNotes } from '#/components/note-actions'
import { FolderRow, NoteRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import { orderStars } from '#/functions/sidebar'
import type { StarKind } from '#/functions/sidebar'
import { failed } from '#/lib/notice'

// The notes and folders I starred: folders first, each in the order dragged (Edit order). Starred channels
// are in the side panel. All of it comes with the root (its stars and the notes tree): nothing to load.
export const Route = createFileRoute('/starred')({
  head: () => ({ meta: [{ title: 'Starred · Nocha' }] }),
  component: StarredPage,
})

function StarredPage() {
  const { notesTree, stars } = useLoaderData({ from: '__root__' })
  const router = useRouter()
  const menus = useNotes(notesTree, stars)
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
  const canEdit = folders.length > 1 || notes.length > 1
  const nameOf = (path: string) => path.split('/').pop()!
  const folderItems = useMemo(() => folders.map((f) => ({ id: f, label: nameOf(f), icon: <Folder /> })), [folders])
  const noteItems = useMemo(() => notes.map((n) => ({ id: n.id, label: n.title, icon: <FileText /> })), [notes])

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
      <PaneHeader title="Starred" icon={<Star className="size-5 shrink-0 text-muted-foreground" />}>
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
      </PaneHeader>
      <div className="mx-auto max-w-3xl px-2 pt-3 pb-28 md:px-6">
        {!folders.length && !notes.length && <Empty>Nothing starred yet. Tap the star on a note or folder to keep it here.</Empty>}
        {editing && canEdit ? (
          <div className="flex flex-col gap-4 px-2">
            {folders.length > 0 && <ReorderList look="card" items={folderItems} onMove={(refs) => void save('folder', refs)} />}
            {notes.length > 0 && <ReorderList look="card" items={noteItems} onMove={(refs) => void save('note', refs)} />}
          </div>
        ) : (
          <>
            {folders.map((f) => (
              <FolderRow key={f} path={f} where={f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : undefined} count={menus.actions.countIn(f)} menus={menus} />
            ))}
            {folders.length > 0 && notes.length > 0 && <hr className="mx-2 my-2" />}
            {notes.map((n) => (
              <NoteRow key={n.id} note={n} aside={n.folder} menus={menus} />
            ))}
          </>
        )}
      </div>
    </div>
  )
}
