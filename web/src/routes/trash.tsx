import { createFileRoute, useRouter } from '@tanstack/react-router'
import { ArchiveRestore, Copy, Paperclip, Trash2 } from 'lucide-react'
import { FolderMark } from '#/components/FolderMark'
import { NoteSign } from '#/components/NoteSign'
import { useState } from 'react'
import { toast } from 'sonner'
import { askConfirm } from '#/components/Ask'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { Button } from '#/components/ui/button'
import { emptyNotesTrash, getTrash, restoreFromTrash } from '#/functions/notes'
import { copy } from '#/lib/copy'
import { fromNow } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { cn } from '#/lib/utils'

// Deleted notes and folders (the notes folder's .trash/), newest first: Restore puts one back where
// it was; Empty Trash deletes them for good, after asking. Nothing is deleted by itself.
export const Route = createFileRoute('/trash')({
  loader: () => getTrash(),
  head: () => ({ meta: [{ title: 'Trash · Nocha' }] }),
  component: TrashPage,
})

const ICONS = { folder: FolderMark, file: Paperclip }

function TrashPage() {
  const items = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setBusy(true)
    try {
      const r = await fn()
      if (!r.ok) toast.error(r.error)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      await router.invalidate()
      setBusy(false)
    }
  }
  const restore = (name: string) =>
    run(async () => {
      const r = await restoreFromTrash({ data: name })
      if (r.ok) toast(`Restored to “${r.to}”`)
      return r
    })
  const empty = async () => {
    const n = items.length
    const ok = await askConfirm({
      title: 'Empty Trash?',
      body: `${n === 1 ? 'The 1 item in it is' : `All ${n} items in it are`} deleted from the Trash, with no Undo. A history of your notes, if you keep one, still has them.`,
      action: 'Empty Trash',
      destructive: true,
    })
    if (ok) await run(() => emptyNotesTrash({ data: items.map((i) => i.name) }))
  }

  return (
    <div>
      <PaneHeader title="Trash" icon={<Trash2 />}>
        {items.length > 0 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void empty()}>
            Empty Trash
          </Button>
        )}
      </PaneHeader>
      <div className="page-column pb-[30vh]">
        {items.length === 0 && <Empty>The Trash is empty. Deleted notes and folders wait here.</Empty>}
        <ul className="divide-y">
          {items.map((i) => {
            const Icon = i.kind === 'note' ? null : ICONS[i.kind]
            const look = 'size-4 shrink-0 text-muted-foreground'
            const slash = i.from.lastIndexOf('/')
            const name = i.from.slice(slash + 1)
            return (
              <RowMenu<HTMLLIElement>
                key={i.name}
                model={{
                  title: name,
                  actions: [
                    { label: 'Restore', icon: <ArchiveRestore />, onSelect: () => void (busy || restore(i.name)) },
                    { label: 'Copy name', icon: <Copy />, onSelect: () => void copy(name, 'Name') },
                  ],
                  remind: null,
                }}
              >
              {(ref, menuOpen) => (
              <li ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'flex items-center gap-3 px-4 py-2.5 md:px-5')}>
                {Icon ? <Icon className={look} /> : <NoteSign id={i.from} className={look} />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px]">{name}</div>
                  <div className="truncate text-xs text-muted-foreground" suppressHydrationWarning>
                    {slash < 0 ? '' : `${i.from.slice(0, slash).split('/').join(' / ')} · `}
                    deleted {fromNow(i.deletedAt, Date.now())}
                  </div>
                </div>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void restore(i.name)} aria-label={`Restore ${i.from}`}>
                  <ArchiveRestore /> Restore
                </Button>
              </li>
              )}
              </RowMenu>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
