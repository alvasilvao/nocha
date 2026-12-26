// My own sections in the side panel (server/sections.server.ts), above Starred. Each has a ⋯ menu: add to it,
// put it in order, rename it, delete it. A channel's row is the panel's own (`channelRow`); a folder opens its
// page, and a note opens itself.
import { Link, useRouter } from '@tanstack/react-router'
import { ArrowUpDown, ChevronRight, Ellipsis, FileText, Folder, Hash, ListOrdered, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { askText } from '#/components/Ask'
import { ReorderList } from '#/components/ReorderList'
import type { ReorderItem } from '#/components/ReorderList'
import { fillSection } from '#/components/SectionDialogs'
import { FolderMenu, NoteMenu, useNotes } from '#/components/note-actions'
import type { Notes, Tree } from '#/components/note-actions'
import { sectionArrow, sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Button } from '#/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import type { ChannelSummary } from '#/functions/channels'
import { nameSection, newSection, removeSection, sortSection, sortSections, undoRemoveSection } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
import type { Star } from '#/functions/sidebar'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { failed } from '#/lib/notice'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** A section's item that's still there. */
type Found =
  | { key: string; kind: 'channel'; channel: ChannelSummary }
  | { key: string; kind: 'folder'; path: string; name: string }
  | { key: string; kind: 'note'; note: NoteRef }

const keyOf = (i: SectionItem) => `${i.kind}:${i.ref}`
const fromKey = (key: string): SectionItem => {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as SectionItem['kind'], ref: key.slice(at + 1) }
}

/** Changes sections, then reloads the panel (or says it failed). */
function useSave() {
  const router = useRouter()
  return async <T,>(change: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await change()
    } catch (e) {
      failed(e, "Couldn't change the section")
    } finally {
      await router.invalidate()
    }
  }
}

export function PanelSections({
  sections,
  channels,
  stars,
  tree,
  channelRow,
}: {
  sections: PanelSection[]
  channels: ChannelSummary[]
  stars: Star[]
  tree: Tree
  channelRow: (c: ChannelSummary, inSection: PanelSection) => React.ReactNode
}) {
  const save = useSave()
  const notes = useNotes(tree, stars)
  const [sorting, setSorting] = useState(false)
  if (sorting)
    return (
      <section aria-label="Order of sections">
        <div className="flex items-center pr-2">
          <span className={cn(sectionTrigger, 'pointer-events-none flex-1')}>Your sections</span>
          <Done onClick={() => setSorting(false)} />
        </div>
        <ReorderList items={sections.map((s) => ({ id: String(s.id), label: s.name, icon: <ListOrdered /> }))} onMove={(ids) => void save(() => sortSections({ data: ids.map(Number) }))} />
      </section>
    )
  return sections.map((s) => (
    <OneSection key={s.id} section={s} channels={channels} notes={notes} channelRow={channelRow} onSort={sections.length > 1 ? () => setSorting(true) : undefined} />
  ))
}

const Done = ({ onClick }: { onClick: () => void }) => (
  <Button size="sm" variant="ghost" className="mt-4 mb-0.5 font-semibold" onClick={onClick}>
    Done
  </Button>
)

function OneSection({
  section,
  channels,
  notes,
  channelRow,
  onSort,
}: {
  section: PanelSection
  channels: ChannelSummary[]
  notes: Notes
  channelRow: (c: ChannelSummary, inSection: PanelSection) => React.ReactNode
  onSort?: () => void
}) {
  const save = useSave()
  const [editing, setEditing] = useState(false)
  const { id, name } = section
  // Leaving out what's gone since (a note deleted outside Nocha, say).
  const items = section.items.flatMap((i): Found[] => {
    const key = keyOf(i)
    if (i.kind === 'channel') {
      const channel = channels.find((c) => c.id === i.ref)
      return channel ? [{ key, kind: 'channel', channel }] : []
    }
    if (i.kind === 'folder') return notes.tree.folders.includes(i.ref) ? [{ key, kind: 'folder', path: i.ref, name: i.ref.split('/').pop()! }] : []
    const note = notes.tree.notes.find((n) => n.id === i.ref)
    return note ? [{ key, kind: 'note', note }] : []
  })

  const rename = async () => {
    const to = await askText({ title: 'Rename section', value: name, action: 'Rename' })
    if (to && to !== name) await save(() => nameSection({ data: { id, name: to } }))
  }
  const remove = async () => {
    const was = await save(() => removeSection({ data: id }))
    if (was) toast(`Deleted the section ${name}`, { icon: '🗑️', duration: 8000, action: { label: 'Undo', onClick: () => void save(() => undoRemoveSection({ data: was })) } })
  }

  return (
    <Collapsible defaultOpen asChild>
      <section aria-label={name}>
        <div className="flex items-center pr-2">
          <CollapsibleTrigger className={cn(sectionTrigger, 'min-w-0 flex-1')}>
            <ChevronRight className={sectionArrow} />
            <span className="truncate">{name}</span>
          </CollapsibleTrigger>
          {editing && items.length > 1 ? (
            <Done onClick={() => setEditing(false)} />
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" className="mt-4 mb-0.5 shrink-0 text-muted-foreground" title="Section actions" aria-label={`Actions for the section ${name}`}>
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem onSelect={() => fillSection(id)}>
                  <ListPlus /> Add…
                </DropdownMenuItem>
                {items.length > 1 && (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <ArrowUpDown /> Edit order
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => void rename()}>
                  <Pencil /> Rename…
                </DropdownMenuItem>
                {onSort && (
                  <DropdownMenuItem onSelect={onSort}>
                    <ListOrdered /> Move sections
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                  <Trash2 /> Delete section
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <CollapsibleContent>
          {editing && items.length > 1 ? (
            <ReorderList items={items.map(asReorder)} onMove={(keys) => void save(() => sortSection({ data: { id, items: keys.map(fromKey) } }))} />
          ) : (
            items.map((i) => (i.kind === 'channel' ? channelRow(i.channel, section) : <NotesItem key={i.key} item={i} notes={notes} section={section} />))
          )}
          {items.length === 0 && (
            <button type="button" onClick={() => fillSection(id)} className={cn(sidebarRow, 'mx-2 flex w-[calc(100%-1rem)] items-center gap-1.5 rounded-md px-3 text-muted-foreground hover:bg-accent max-md:gap-2.5 max-md:px-2')}>
              <Plus className={sidebarIcon} />
              <span className="truncate">Add channels, folders, notes</span>
            </button>
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

const asReorder = (i: Found): ReorderItem =>
  i.kind === 'channel'
    ? { id: i.key, label: i.channel.dm?.label ?? i.channel.name, icon: i.channel.dm ? <span>{i.channel.dm.icon}</span> : <Hash strokeWidth={2.25} /> }
    : i.kind === 'folder'
      ? { id: i.key, label: i.name, icon: <Folder /> }
      : { id: i.key, label: i.note.title, icon: <FileText /> }

/** A folder's or a note's row. */
function NotesItem({ item, notes, section }: { item: Exclude<Found, { kind: 'channel' }>; notes: Notes; section: PanelSection }) {
  const ui = useParts()
  const row = cn(sidebarRow, ui.panelLink, 'select-none [-webkit-touch-callout:none] data-[menu]:bg-accent data-[pressed]:bg-accent md:gap-1.5')
  // Lit by hand: only when it's this one that's open, not a folder inside it.
  const byHand = { activeProps: { 'data-status': undefined } }
  if (item.kind === 'note')
    return (
      <NoteMenu<HTMLAnchorElement> note={item.note} notes={notes} inSection={section}>
        {(ref, menuOpen) => (
          <Link {...noteLink(item.note.id, notes.tree.posts[item.note.id])} {...byHand} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(row, item.note.id === notes.active?.id && ui.panelLinkOn)}>
            <FileText className={sidebarIcon} />
            <span className="truncate">{item.note.title}</span>
          </Link>
        )}
      </NoteMenu>
    )
  return (
    <FolderMenu<HTMLAnchorElement> folder={item} notes={notes} inSection={section}>
      {(ref, menuOpen) => (
        <Link to="/folders/$" params={{ _splat: noteSlug(item.path) }} search={{}} {...byHand} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(row, item.path === notes.activeFolder && ui.panelLinkOn)}>
          <Folder className={sidebarIcon} />
          <span className="truncate">{item.name}</span>
        </Link>
      )}
    </FolderMenu>
  )
}

/** The last row of the panel: names a section, then asks what goes in it. */
export function NewSectionRow() {
  const save = useSave()
  const ui = useParts()
  const add = async () => {
    const name = await askText({ title: 'New section', body: 'For the channels, folders and notes you want together. An emoji in front works too: 🚴 Cycling', action: 'Create' })
    if (!name) return
    const r = await save(() => newSection({ data: { name } }))
    if (r) fillSection(r.id)
  }
  return (
    <button type="button" onClick={() => void add()} className={cn(sidebarRow, ui.panelLink, 'mt-4 mb-4 w-[calc(100%-1rem)] text-left md:gap-1.5')}>
      <Plus className={sidebarIcon} />
      <span className="flex-1 truncate">New section</span>
    </button>
  )
}
