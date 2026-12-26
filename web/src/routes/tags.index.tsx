import { Link, createFileRoute, getRouteApi } from '@tanstack/react-router'
import { Hash } from 'lucide-react'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { PageMenu, heldRow } from '#/components/RowMenu'
import { useTagActions } from '#/components/tag-menu'
import { cn } from '#/lib/utils'

const root = getRouteApi('__root__')

// Every tag in the notes, A–Z with how many notes have it; nested tags (#sport/cycling) under their
// parent. The list comes with the root's notes tree (functions/notes.ts getNotesTree).
export const Route = createFileRoute('/tags/')({
  head: () => ({ meta: [{ title: 'Tags · Nocha' }] }),
  component: TagsPage,
})

function TagsPage() {
  const tags = root.useLoaderData({ select: (d) => d.notesTree.tags })
  const actions = useTagActions()
  return (
    <div>
      <PaneHeader title="Tags" icon={<Hash className="size-5 text-muted-foreground" />} />
      {tags.length === 0 ? (
        <Empty>No tags yet. Write #idea (or any word after a #) in a note to tag it.</Empty>
      ) : (
        <ul className="mx-auto max-w-3xl px-2 py-3 md:px-6">
          {tags.map((t) => {
            const depth = t.tag.split('/').length - 1
            return (
              <li key={t.tag}>
                <PageMenu title={`#${t.tag}`} actions={actions(t.tag)}>
                {(ref, menuOpen) => (
                <Link
                  ref={ref}
                  data-menu={menuOpen ? '' : undefined}
                  to="/tags/$"
                  params={{ _splat: t.tag }}
                  className={cn(heldRow, 'flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-muted/50')}
                  style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
                >
                  <span className="truncate text-sm font-medium">#{depth ? t.tag.slice(t.tag.lastIndexOf('/') + 1) : t.tag}</span>
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">{t.count}</span>
                </Link>
                )}
                </PageMenu>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
