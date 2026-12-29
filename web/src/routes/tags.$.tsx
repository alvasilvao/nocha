import { createFileRoute } from '@tanstack/react-router'
import { Hash } from 'lucide-react'
import { FindBar, NotesBody, NotesHeader, PathLine, PathTitle, RowGroup, RowsNote, SortTabs, askedIn, useFindBox } from '#/components/NotesPage'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { useAllNotes } from '#/components/note-actions'
import { NoteRow, TagRow } from '#/components/note-rows'
import { getTagged } from '#/functions/notes'
import type { FolderSort, TagView } from '#/functions/notes'
import { nameHas } from '#/lib/find-names'
import { findable } from '#/lib/post-title'

// One tag's notes: /tags/sport/cycling, as a folder's page. A parent tag (#sport) holds its nested tags' notes too, and
// has those tags on top. Each note shows its first lines that carry the tag (the ideas themselves, in a daily note).
// ?sort=name: by name, not last changed.
export const Route = createFileRoute('/tags/$')({
  validateSearch: (s: Record<string, unknown>): { sort?: FolderSort; q?: string } => ({ ...(s.sort === 'name' ? { sort: 'name' as const } : {}), ...askedIn(s) }),
  loaderDeps: ({ search }) => ({ sort: search.sort }),
  loader: ({ params, deps }) => getTagged({ data: { tag: params._splat ?? '', sort: deps.sort } }),
  head: ({ loaderData }) => ({ meta: [{ title: `#${loaderData?.tag ?? 'tag'} · Nocha` }] }),
  component: TagPage,
})

function TagPage() {
  const view = Route.useLoaderData()
  if (!view)
    return (
      <div>
        <PaneHeader title="Tag" icon={<Hash />} />
        <Empty>That isn’t a tag.</Empty>
      </div>
    )
  return <Tag view={view} />
}

function Tag({ view: { tag, nested, notes, total } }: { view: TagView }) {
  const menus = useAllNotes()
  const { sort, q: asked } = Route.useSearch()
  const [q, setQ] = useFindBox(tag, asked)
  const has = nameHas(q)
  const inside = (t: string) => t.slice(tag.length + 1)
  // The ones right inside; found, the deeper ones too.
  const tags = nested.filter((t) => (q.trim() ? has(inside(t.tag)) : !inside(t.tag).includes('/')))
  const shown = notes.filter((n) => has(findable(n.title)))
  return (
    <div>
      <NotesHeader title={<PathTitle of="tag" path={tag} sort={sort} />} icon={<Hash />} menus={menus} />
      <NotesBody>
        <PathLine of="tag" path={tag} sort={sort} />
        <FindBar q={q} setQ={setQ} placeholder={`Find in #${tag.split('/').pop()}`}>
          <SortTabs sort={sort} />
        </FindBar>
        <RowGroup name="Tags inside" items={tags} row={(t) => <TagRow key={t.tag} tag={t.tag} name={inside(t.tag)} count={t.count} sort={sort} />} />
        <RowGroup name="Notes" items={shown} row={(n) => <NoteRow key={n.id} note={n} when={n.when} where={n.folder} lines={n.lines.length ? n.lines : [n.excerpt]} wrap menus={menus} />} />
        {!tags.length && !shown.length && <Empty>{total ? 'Nothing here by that name.' : `No notes have #${tag} any more.`}</Empty>}
        {total > notes.length && (
          <RowsNote>
            The first {notes.length} of {total}.
          </RowsNote>
        )}
      </NotesBody>
    </div>
  )
}
