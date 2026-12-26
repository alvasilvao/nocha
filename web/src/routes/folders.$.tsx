import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { FilePlus, Folder, FolderOpen, Hash } from 'lucide-react'
import { toast } from 'sonner'
import { FolderPath } from '#/components/FolderPath'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { SmallTabs } from '#/components/SmallTabs'
import { Button } from '#/components/ui/button'
import { getFolder, newUntitled } from '#/functions/notes'
import type { FolderSort } from '#/functions/notes'
import { channelLink } from '#/lib/channel-link'
import { noteSlug } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'

// One folder: /folders/projects/nocha (as a note's address: lower case, dashes for spaces). The folders in
// it, then its notes, each with its first line and when it changed. ?sort=name: by name, not last changed;
// it stays on while going from folder to folder. /folders: the top of the notes.
export const Route = createFileRoute('/folders/$')({
  validateSearch: (s: Record<string, unknown>): { sort?: FolderSort } => (s.sort === 'name' ? { sort: 'name' } : {}),
  loaderDeps: ({ search }) => ({ sort: search.sort }),
  loader: ({ params, deps }) => getFolder({ data: { slug: params._splat ?? '', sort: deps.sort } }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.name ?? 'Folder'} · Notes · Nocha` }] }),
  component: FolderPage,
})

const SORTS: Record<FolderSort, string> = { changed: 'Last changed', name: 'Name' }

const row = 'flex rounded-md px-2 py-2 transition-colors hover:bg-muted/50'

function FolderPage() {
  const view = Route.useLoaderData()
  const { sort } = Route.useSearch()
  const navigate = useNavigate()
  const router = useRouter()
  if (!view)
    return (
      <div>
        <PaneHeader title="Folder" />
        <Empty>There’s no folder at this address.</Empty>
      </div>
    )
  const { path, name, channel, folders, notes, total } = view
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

  const newNote = async () => {
    const r = await newUntitled({ data: path })
    if (!r.ok) return void toast.error(r.error)
    await navigate({ to: '/notes/$', params: { _splat: noteSlug(r.id) }, search: { new: true } })
    void router.invalidate()
  }

  return (
    <div>
      <PaneHeader title={name} icon={<FolderOpen className="size-5 shrink-0 text-muted-foreground" />}>
        {channel && (
          <Link {...channelLink(channel)} className="max-w-32 truncate text-sm text-muted-foreground hover:text-foreground">
            #{channel}
          </Link>
        )}
        <Button size="icon-sm" variant="ghost" title="New note here" aria-label="New note here" onClick={newNote}>
          <FilePlus />
        </Button>
      </PaneHeader>
      <div className="mx-auto max-w-3xl px-2 pt-3 pb-28 md:px-6">
        <div className="mb-1 flex min-h-9 items-center justify-between gap-3 px-2">
          <div className="flex min-w-0 flex-1 items-center text-xs text-muted-foreground">
            {path && (
              <Link to="/folders/$" params={{ _splat: '' }} search={{ sort }} className="shrink-0 hover:text-foreground hover:underline">
                Notes
              </Link>
            )}
            {parent && (
              <>
                <span className="shrink-0 px-1 opacity-60">/</span>
                <FolderPath folder={parent} sort={sort} />
              </>
            )}
          </div>
          {notes.length > 1 && (
            <SmallTabs
              label="Order"
              tabs={SORTS}
              value={sort ?? 'changed'}
              onPick={(s) => void navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: s === 'name' ? { sort: s } : {}, replace: true })}
              className="shrink-0"
            />
          )}
        </div>
        {folders.map((f) => (
          <Link key={f.path} to="/folders/$" params={{ _splat: noteSlug(f.path) }} search={{ sort }} className={`${row} items-center gap-2 text-sm`}>
            {f.channel ? <Hash className="size-4 shrink-0 text-muted-foreground" aria-label="Channel" /> : <Folder className="size-4 shrink-0 text-muted-foreground" />}
            <span className="truncate font-medium">{f.path.split('/').pop()}</span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {f.count} {f.count === 1 ? 'note' : 'notes'}
            </span>
          </Link>
        ))}
        {folders.length > 0 && notes.length > 0 && <hr className="mx-2 my-2" />}
        {notes.map((n) => (
          <Link key={n.id} {...noteLink(n.id, n.post)} className={`${row} flex-col gap-0.5`}>
            <span className="flex items-baseline gap-2">
              <span className="truncate text-sm font-medium">{n.title}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{n.when}</span>
            </span>
            {n.excerpt && <span className="truncate text-xs text-muted-foreground">{n.excerpt}</span>}
          </Link>
        ))}
        {total > notes.length && (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            The first {notes.length} of {total}.{' '}
            <Link to="/search" search={path ? { q: `in:"${path}" ` } : {}} className="text-primary underline">
              Search in this folder
            </Link>
          </p>
        )}
        {!folders.length && !notes.length && <Empty>Nothing in this folder yet.</Empty>}
      </div>
    </div>
  )
}
