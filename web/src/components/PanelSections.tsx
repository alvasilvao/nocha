import { ProjectMark } from '#/components/ProjectMark'
// My own sections in the side panel (server/sections.server.ts), among Nocha's (Starred, Channels, DM agents), in the order dragged. Each of mine has a menu (its ⋯, or a right-click
// or a long-press on its name): add to it, put it in order, rename it, delete it. A channel's row is the panel's own (`channelRow`); a folder opens its
// page, and a note opens itself.
import { Link, useRouter } from '@tanstack/react-router'
import { PanelLeftClose, Archive, ArrowUpDown, ChevronRight, Ellipsis, ListOrdered, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { projectLink, type ProjectLink } from '#/lib/projects'
import { showProjectSection } from '#/functions/projects'
import { useProjectArchive } from './NewProject'
import { FolderMark } from '#/components/FolderMark'
import { Fragment, useState } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import { AgentIcon } from '#/components/AgentIcon'
import { askText } from '#/components/Ask'
import { DropLine, dragRow, dragSection, dropLook, itemKey, useRowDrop, useSectionDrop } from '#/components/panel-drag'
import { ReorderList } from '#/components/ReorderList'
import type { ReorderItem } from '#/components/ReorderList'
import { MenuItems } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { ProjectMenu } from '#/components/ProjectMenu'
import { RowMenu } from '#/components/RowMenu'
import { fillSection } from '#/components/SectionDialogs'
import { FolderMenu, NoteMenu, useNotes } from '#/components/note-actions'
import type { Notes, Tree } from '#/components/note-actions'
import { rowMenuLook, sectionArrow, sectionRows, sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Button } from '#/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import type { ChannelSummary } from '#/functions/channels'
import { nameSection, newSection, removeSection, sortSection, sortSections, undoRemoveSection } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
import type { Star } from '#/functions/sidebar'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { useTouch } from '#/hooks/use-touch'
import { failed } from '#/lib/notice'
import { sectionOrder } from '#/lib/section-order'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'
import { noteName } from '#/lib/post-title'

/** A section's item that's still there. */
type Found =
  | { key: string; kind: 'channel'; channel: ChannelSummary }
  | { key: string; kind: 'folder'; path: string; name: string }
  | { key: string; kind: 'note'; note: NoteRef }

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
  projects = [],
  channels,
  stars,
  tree,
  channelRow,
  order = [],
  nochas,
}: {
  sections: PanelSection[]
  projects?: ProjectLink[]
  channels: ChannelSummary[]
  stars: Star[]
  tree: Tree
  channelRow: (c: ChannelSummary, inSection: PanelSection) => React.ReactNode
  /** Every section's id, in order (lib/section-order.ts). */
  order?: number[]
  /** Nocha's own that show. */
  nochas: NochaSection[]
}) {
  const save = useSave()
  const notes = useNotes(tree, stars)
  const [sorting, setSorting] = useState(false)
  const touch = useTouch()
  // One of Nocha's that isn't shown (nothing's starred, say) keeps its place.
  const all = sectionOrder(order, sections.map((s) => s.id))
  const { line, drop } = useSectionDrop(all)
  const shown = all.flatMap((id) => [...sections, ...nochas].find((s) => s.id === id) ?? [])
  const onSort = shown.length > 1 ? () => setSorting(true) : undefined
  if (sorting)
    return (
      <section aria-label="Order of sections">
        <div className="flex items-center pr-2">
          <span className={cn(sectionTrigger, 'pointer-events-none flex-1')}>Sections</span>
          <Done onClick={() => setSorting(false)} />
        </div>
        <ReorderList items={shown.map((s) => ({ id: String(s.id), label: s.name, icon: 'show' in s ? s.icon : <ListOrdered /> }))} onMove={(ids) => void save(() => sortSections({ data: ids.map(Number) }))} />
      </section>
    )
  return (
    <div {...drop} className="relative">
      <DropLine at={line} />
      {shown.map((s) =>
        'show' in s ? (
          <Fragment key={s.id}>{s.show(onSort ? { actions: [moveSections(onSort)], drag: touch ? undefined : { draggable: true, ...dragSection(s.id) } } : { actions: [] })}</Fragment>
        ) : (
          <OneSection key={s.id} project={projects.find((p) => p.section === s.id)} section={s} channels={channels} notes={notes} channelRow={channelRow} onSort={onSort} />
        ),
      )}
    </div>
  )
}

/** One of Nocha's sections, by its id in lib/section-order.ts; its element has `data-panel-section`, that id. */
export type NochaSection = { id: number; name: string; icon: React.ReactNode; show: (move: SectionMove) => React.ReactNode }
/** For its heading: its menu's line (none when it's the only section), and its name's drag (none on a phone). */
type SectionMove = { actions: MenuAction[]; drag?: { draggable: true } & ReturnType<typeof dragSection> }
const moveSections = (onSelect: () => void): MenuAction => ({ label: 'Move sections', icon: <ListOrdered />, onSelect })

const Done = ({ onClick }: { onClick: () => void }) => (
  <Button size="sm" variant="ghost" className="mt-4 mb-0.5 font-semibold" onClick={onClick}>
    Done
  </Button>
)

function OneSection({
  section,
  project,
  channels,
  notes,
  channelRow,
  onSort,
}: {
  section: PanelSection
  project?: ProjectLink
  channels: ChannelSummary[]
  notes: Notes
  channelRow: (c: ChannelSummary, inSection: PanelSection) => React.ReactNode
  onSort?: () => void
}) {
  const save = useSave()
  const [editing, setEditing] = useState(false)
  const { over, line, drop } = useRowDrop(section, section.items)
  const touch = useTouch()
  const { id, name } = section
  const archive = useProjectArchive()
  const router = useRouter()
  // Leaving out what's gone since (a note deleted outside Nocha, say).
  const items = section.items.flatMap((i): Found[] => {
    const key = itemKey(i)
    if (i.kind === 'channel') {
      const channel = channels.find((c) => c.id === i.ref)
      return channel ? [{ key, kind: 'channel', channel }] : []
    }
    if (i.kind === 'folder') return notes.tree.folders.includes(i.ref) ? [{ key, kind: 'folder', path: i.ref, name: i.ref.split('/').pop()! }] : []
    const note = notes.tree.notes.find((n) => n.id === i.ref)
    return note ? [{ key, kind: 'note', note }] : []
  })

  const rename = async () => {
    const to = await askText({ title: 'Name and icon', value: name, action: 'Save', icon: true })
    if (to && to !== name) await save(() => nameSection({ data: { id, name: to } }))
  }
  const remove = async () => {
    const was = await save(() => removeSection({ data: id }))
    if (was) toast(`Deleted the section ${name}`, { icon: '🗑️', duration: 8000, action: { label: 'Undo', onClick: () => void save(() => undoRemoveSection({ data: was })) } })
  }

  const actions: MenuAction[] = [
    ...(project ? [{ label: 'Open project', icon: <ProjectMark />, onSelect: () => void router.navigate(projectLink(project.id)) }] : []),
    { label: 'Add…', icon: <ListPlus />, onSelect: () => fillSection(id) },
    ...(items.length > 1 ? [{ label: 'Edit order', icon: <ArrowUpDown />, onSelect: () => setEditing(true) }] : []),
    { label: 'Name and icon…', icon: <Pencil />, onSelect: () => void rename() },
    ...(project ? [{ label: 'Archive project…', icon: <Archive />, onSelect: () => void archive(project) }] : []),
    ...(onSort ? [moveSections(onSort)] : []),
  ]
  const deleting: MenuAction = project
    ? { label: 'Remove from sidebar', icon: <PanelLeftClose />, onSelect: () => void save(() => showProjectSection({ data: { id: project.id, visible: false } })) }
    : { label: 'Delete section', icon: <Trash2 />, destructive: true, onSelect: () => void remove() }
  const model: MenuModel = { title: name, actions: [...actions, deleting], remind: null }

  return (
    <Collapsible defaultOpen asChild>
      <section aria-label={name} data-panel-section={id} {...drop} className={cn('relative', over && line === null && dropLook)}>
        <DropLine at={line} />
        <div className="flex items-center pr-2">
          <RowMenu<HTMLButtonElement> model={model}>
            {(ref, menuOpen) => (
              <CollapsibleTrigger ref={ref} {...(onSort && !touch ? { draggable: true, ...dragSection(id) } : {})} data-menu={menuOpen ? '' : undefined} className={cn(sectionTrigger, rowMenuLook, 'min-w-0 flex-1')}>
                <ChevronRight className={sectionArrow} />
                <span className="truncate">{name}</span>
              </CollapsibleTrigger>
            )}
          </RowMenu>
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
                <MenuItems actions={actions} onSelect={(a) => a.onSelect()} />
                <DropdownMenuSeparator />
                <MenuItems actions={[deleting]} onSelect={(a) => a.onSelect()} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <CollapsibleContent className={sectionRows}>
          {project && !editing && <ProjectRow project={project} />}
          {editing && items.length > 1 ? (
            <ReorderList items={items.map(asReorder)} onMove={(keys) => void save(() => sortSection({ data: { id, items: keys.map(fromKey) } }))} />
          ) : (
            items.map((i) => (i.kind === 'channel' ? channelRow(i.channel, section) : <NotesItem key={i.key} item={i} notes={notes} section={section} />))
          )}
          {items.length === 0 && (
            <RowMenu<HTMLButtonElement> model={model}>
              {(ref, menuOpen) => (
                <button ref={ref} type="button" onClick={() => fillSection(id)} data-menu={menuOpen ? '' : undefined} className={cn(sidebarRow, rowMenuLook, 'mx-2 flex w-[calc(100%-1rem)] items-center gap-1.5 rounded-md px-3 text-muted-foreground hover:bg-accent max-md:gap-2.5 max-md:px-2 pl-[calc(0.75rem+var(--row-indent,0px))] max-md:pl-[calc(0.5rem+var(--row-indent,0px))]')}>
                  <Plus className={sidebarIcon} />
                  <span className="truncate">Add channels, folders, notes</span>
                </button>
              )}
            </RowMenu>
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

const asReorder = (i: Found): ReorderItem =>
  i.kind === 'channel'
    ? { id: i.key, label: i.channel.dm?.label ?? i.channel.name, icon: i.channel.dm ? <span><AgentIcon icon={i.channel.dm.icon} /></span> : <ChannelIcon strokeWidth={2.25} /> }
    : i.kind === 'folder'
      ? { id: i.key, label: i.name, icon: <FolderMark strokeWidth={2.25} /> }
      : { id: i.key, label: noteName(i.note.title), icon: <NoteSign id={i.note.id} strokeWidth={2.25} /> }

/** The way to a project's page, first in its section. Not one of its items: it stays first, and can't be taken out. */
function ProjectRow({ project }: { project: ProjectLink }) {
  const ui = useParts()
  return (
    <ProjectMenu<HTMLAnchorElement> project={project}>
      {(ref, menuOpen) => (
        <Link {...projectLink(project.id)} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(sidebarRow, ui.panelLink, rowMenuLook, 'md:gap-1.5')}>
          <ProjectMark className={sidebarIcon} />
          <span className="truncate">{project.name}</span>
        </Link>
      )}
    </ProjectMenu>
  )
}

/** A folder's or a note's row. */
function NotesItem({ item, notes, section }: { item: Exclude<Found, { kind: 'channel' }>; notes: Notes; section: PanelSection }) {
  const ui = useParts()
  const row = cn(sidebarRow, ui.panelLink, rowMenuLook, 'md:gap-1.5')
  // Lit by hand: only when it's this one that's open, not a folder inside it.
  const byHand = { activeProps: { 'data-status': undefined } }
  if (item.kind === 'note')
    return (
      <NoteMenu<HTMLAnchorElement> note={item.note} notes={notes} inSection={section}>
        {(ref, menuOpen) => (
          <Link {...noteLink(item.note.id, notes.tree.posts[item.note.id])} {...dragRow({ item: fromKey(item.key), name: noteName(item.note.title), from: section })} {...byHand} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(row, item.note.id === notes.active?.id && ui.panelLinkOn)}>
            <NoteSign id={item.note.id} className={sidebarIcon} />
            <span className="truncate">{noteName(item.note.title)}</span>
          </Link>
        )}
      </NoteMenu>
    )
  return (
    <FolderMenu<HTMLAnchorElement> folder={item} notes={notes} inSection={section}>
      {(ref, menuOpen) => (
        <Link to="/folders/$" params={{ _splat: noteSlug(item.path) }} search={{}} {...dragRow({ item: fromKey(item.key), name: item.name, from: section })} {...byHand} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(row, item.path === notes.activeFolder && ui.panelLinkOn)}>
          <FolderMark className={sidebarIcon} />
          <span className="truncate">{item.name}</span>
        </Link>
      )}
    </FolderMenu>
  )
}

/** Makes a section: asks its name, then what goes in it. */
export function useNewSection() {
  const save = useSave()
  return async () => {
    const name = await askText({ title: 'New section', body: 'For the channels, folders and notes you want together. Pick an icon for it, if you like.', action: 'Create', icon: true })
    if (!name) return
    const r = await save(() => newSection({ data: { name } }))
    if (r) fillSection(r.id)
  }
}

/** Makes a section, as a line of a menu. */
export const newSectionAction = (add: () => Promise<void>): MenuAction => ({ label: 'New section…', icon: <Plus />, onSelect: () => void add() })

/** The last row of the panel. */
export function NewSectionRow() {
  const add = useNewSection()
  const ui = useParts()
  return (
    <RowMenu<HTMLButtonElement> model={{ title: 'Sections', actions: [newSectionAction(add)], remind: null }}>
      {(ref, menuOpen) => (
        <button ref={ref} type="button" onClick={() => void add()} data-menu={menuOpen ? '' : undefined} className={cn(sidebarRow, ui.panelLink, rowMenuLook, 'mt-4 mb-4 w-[calc(100%-1rem)] text-left md:gap-1.5')}>
          <Plus className={sidebarIcon} />
          <span className="flex-1 truncate">New section</span>
        </button>
      )}
    </RowMenu>
  )
}
