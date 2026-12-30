import { createFileRoute } from '@tanstack/react-router'
import { AllNotesMark } from '#/components/AllNotesMark'
import { AllNotesTabs, FindBar, NotesBody, NotesHeader, PathTitle, RecentButton, RowGroup, askedIn, useFindBox } from '#/components/NotesPage'
import { Empty } from '#/components/PaneHeader'
import { useAllNotes } from '#/components/note-actions'
import { TagRow } from '#/components/note-rows'
import { nameHas } from '#/lib/find-names'

// All notes, by tag: every tag, A–Z, with how many notes have it. A nested one (#sport/cycling) is inside its parent, as
// a folder is; the box finds them all. The list comes with the root's notes tree (functions/notes.ts getNotesTree).
export const Route = createFileRoute('/tags/')({
  validateSearch: askedIn,
  head: () => ({ meta: [{ title: 'Tags · Nocha' }] }),
  component: TagsPage,
})

function TagsPage() {
  const menus = useAllNotes()
  const [q, setQ] = useFindBox('tags', Route.useSearch().q)
  const { tags } = menus.tree
  const shown = tags.filter((t) => (q.trim() ? nameHas(q)(t.tag) : !t.tag.includes('/')))
  return (
    <div>
      <NotesHeader title={<PathTitle of="tag" path="" />} icon={<AllNotesMark />} menus={menus}>
        <RecentButton />
      </NotesHeader>
      <NotesBody>
        <FindBar q={q} setQ={setQ} placeholder="Find a tag">
          <AllNotesTabs value="tags" />
        </FindBar>
        <RowGroup name="Tags" items={shown} row={(t) => <TagRow key={t.tag} tag={t.tag} count={t.count} />} />
        {!shown.length && <Empty>{tags.length ? 'No tag by that name.' : 'No tags yet. Write #idea (or any word after a #) in a note to tag it.'}</Empty>}
      </NotesBody>
    </div>
  )
}
