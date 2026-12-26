// Notes in Nocha's side panel (Home), under the channels.
// Every folder is here, and starts as a plain folder. A folder tagged as a channel (Jobs/Football is
// #football, Daily/ is the Journal) shows a # and its notes open as posts in the channel ("Open as note" for
// the editor). "Show as channel" / "Show as folder" in a folder's menu tag and untag it.
// the notes folder as a tree (folders open and close, remembered in the browser; each folder shows
// its first few notes until you ask for more), today's note,
// new note and new folder, and a long-press (right-click) menu on each note and folder, the same sheet as a channel's or a message's. Searching is the side panel's search box, which covers notes too.
// Keyboard: ↑/↓ move through the tree and open notes as you go, → opens a folder (or steps into
// it), ← closes it (or steps out to its folder).
import { Link, useNavigate, useParams, useRouter, useLoaderData } from '@tanstack/react-router'
import {
  CalendarDays,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Hash,
  Link2,
  NotebookPen,
  Pencil,
  Plus,
  Star,
  StarOff,
  Trash2,
  AlarmClock,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { sectionArrow, sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { pickFolder } from '#/components/FolderPicker'
import { askConfirm, askText } from '#/components/Ask'
import { toastDeleted } from '#/components/delete-toast'
import { MessageSheet, PointMenu, whenLabel } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { useLongPress } from '#/hooks/use-long-press'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { renaming } from '#/lib/note-sessions'
import { deleteFolder, deleteNote, moveFolder, moveNote, newFolder, newUntitled, setChannel } from '#/functions/notes'
import { setStarred } from '#/functions/sidebar'
import { useRemindNote } from '#/components/note-reminder'
import type { Star as StarRef, StarKind } from '#/functions/sidebar'
import type { PostPlace } from '#/functions/notes'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'

type Channel = { folder: string; name: string; fixed: boolean }
export type Tree = {
  folders: string[]
  notes: NoteRef[]
  channels: Channel[]
  posts: Record<string, PostPlace>
  tags: { tag: string; count: number }[]
  version: number
}
export type Node = { name: string; path: string; folders: Node[]; notes: NoteRef[] }

const OPEN_KEY = 'notes-open-folders'
// Whether the Notes section itself is folded away (Home, under the channels).
const SECTION_KEY = 'notes-section-closed'
// An open folder lists this many notes, then a "N more…" row.
const SHOWN = 5
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
// Date-named notes (Daily/2026-12-13) list newest first; everything else A–Z.
const isDated = (s: string) => /^\d{4}-/.test(s)
const byName = (a: string, b: string) => (isDated(a) && isDated(b) ? collator.compare(b, a) : collator.compare(a, b))

function buildTree({ folders, notes }: Pick<Tree, 'folders' | 'notes'>): Node {
  const root: Node = { name: '', path: '', folders: [], notes: [] }
  const nodes = new Map<string, Node>([['', root]])
  const folderNode = (path: string): Node => {
    const found = nodes.get(path)
    if (found) return found
    const slash = path.lastIndexOf('/')
    const parent = folderNode(slash < 0 ? '' : path.slice(0, slash))
    const node: Node = { name: path.slice(slash + 1), path, folders: [], notes: [] }
    parent.folders.push(node)
    nodes.set(path, node)
    return node
  }
  for (const f of folders) folderNode(f)
  for (const n of notes) folderNode(n.folder).notes.push(n)
  for (const node of nodes.values()) {
    node.folders.sort((a, b) => byName(a.name, b.name))
    node.notes.sort((a, b) => byName(a.title, b.title))
  }
  return root
}

const ancestors = (folder: string) => folder.split('/').map((_, i, segs) => segs.slice(0, i + 1).join('/'))
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/**
 * The notes tree and what its rows do, shared by the Notes section and Starred (ChannelList.tsx),
 * where a starred folder opens in place: open folders are the same in both.
 */
export function useNotes(tree: Tree, stars: StarRef[]) {
  const navigate = useNavigate()
  const router = useRouter()
  const activeSlug = useParams({ strict: false, select: (p) => (p as { _splat?: string })._splat })
  const active = activeSlug ? tree.notes.find((n) => noteSlug(n.id) === activeSlug) : undefined
  const root = useMemo(() => buildTree(tree), [tree])
  const folderNodes = useMemo(() => {
    const all = new Map<string, Node>()
    const walk = (n: Node) => n.folders.forEach((f) => (all.set(f.path, f), walk(f)))
    walk(root)
    return all
  }, [root])
  const channels = useMemo(() => new Map(tree.channels.map((c) => [c.folder, c])), [tree.channels])
  const starred = useMemo(() => new Set(stars.map((s) => `${s.kind}:${s.ref}`)), [stars])
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  // Folders showing all their notes, not just the first SHOWN (until the page reloads).
  const [full, setFull] = useState<Set<string>>(() => new Set())
  const showAll = (path: string) => setFull((prev) => new Set(prev).add(path))

  // Open folders are remembered in the browser.
  useEffect(() => {
    try {
      setOpen(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]') as string[]))
    } catch {}
  }, [])
  const setFolder = (path: string, on: boolean) =>
    setOpen((prev) => {
      if (prev.has(path) === on) return prev
      const next = new Set(prev)
      if (on) next.add(path)
      else next.delete(path)
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]))
      return next
    })
  const toggle = (path: string) => setFolder(path, !open.has(path))

  // The open note's folders are shown open.
  useEffect(() => {
    if (active?.folder) for (const a of ancestors(active.folder)) setFolder(a, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the open note changes
  }, [active?.id])

  const go = (id: string, isNew = false) =>
    navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: isNew ? { new: true } : {} })

  const createNote = async (folder: string) => {
    const r = await newUntitled({ data: folder })
    if (!r.ok) return toast.error(r.error)
    for (const a of folder ? ancestors(folder) : []) setFolder(a, true)
    go(r.id, true)
  }

  const createFolder = async (inside: string) => {
    const name = await askText({ title: inside ? `New folder in ${inside}` : 'New folder', action: 'Create' })
    if (!name) return
    // A new folder is a plain folder; its menu shows it as a channel.
    const r = await newFolder({ data: inside ? `${inside}/${name}` : name })
    if (!r.ok) return toast.error(r.error)
    for (const a of ancestors(r.folder)) setFolder(a, true)
    await router.invalidate()
  }

  const showAsChannel = async (folder: string, on: boolean) => {
    const r = await setChannel({ data: { folder, on } })
    if (!r.ok) return toast.error(r.error)
    await router.invalidate()
    if (on && r.channel) toast(`${folder} is #${r.channel} now`, { action: { label: 'Open', onClick: () => openChannel(r.channel!) } })
    else if (!on) toast(`${folder} is a plain folder again`)
  }
  const openChannel = (name: string) => navigate(channelLink(name))

  // Today's note is a post in the Journal, opened there to write in.
  const today = () => navigate({ ...channelLink('journal'), hash: 'today' })

  // ── Long-press (right-click with a mouse) menus ──
  const done = async (r: { ok: true } | { ok: false; error: string }) => {
    if (!r.ok) {
      toast.error(r.error)
      return false
    }
    await router.invalidate()
    return true
  }
  const linksToast = (n: number) => n && toast(`Links updated in ${n} ${n === 1 ? 'note' : 'notes'}`)

  const reminders = useLoaderData({ from: '__root__', select: (d) => d.noteReminders })
  const remind = useRemindNote()

  const actions: Actions = {
    reminderOf: (id) => reminders[id] ?? null,
    remind,
    isStarred: (kind, ref) => starred.has(`${kind}:${ref}`),
    async star(kind, ref, on) {
      try {
        await setStarred({ data: { kind, ref, on } })
      } catch {
        return void toast.error(on ? 'Couldn’t star it' : 'Couldn’t unstar it')
      }
      await router.invalidate()
    },
    today,
    newNote: createNote,
    newFolder: createFolder,
    showAsChannel,
    openChannel,
    openAsNote: (n) => go(n.id),
    openFolder: (folder) => void navigate({ to: '/folders/$', params: { _splat: noteSlug(folder) }, search: {} }),
    async renameNote(n) {
      const title = await askText({ title: 'Rename note', value: n.title, action: 'Rename' })
      if (!title || title === n.title) return
      const r = await renaming(n.id, 'note', () => moveNote({ data: { id: n.id, folder: n.folder, title } }), (x) => x.id)
      if (!(await done(r)) || !r.ok) return
      linksToast(r.linksUpdated)
      if (n.id === active?.id) go(r.id)
    },
    async moveNote(n) {
      const folder = await pickFolder(n.title, n.folder)
      if (folder === null) return
      const r = await renaming(n.id, 'note', () => moveNote({ data: { id: n.id, folder, title: n.title } }), (x) => x.id)
      if (!(await done(r)) || !r.ok) return
      for (const a of folder ? ancestors(folder) : []) setFolder(a, true)
      linksToast(r.linksUpdated)
      if (n.id === active?.id) go(r.id)
    },
    copyLink(n) {
      navigator.clipboard?.writeText(`[[${n.title}]]`)
      toast('Link copied')
    },
    async deleteNote(n) {
      const r = await deleteNote({ data: n.id })
      if (!(await done(r)) || !r.ok) return
      const wasOpen = n.id === active?.id
      toastDeleted(`Deleted “${n.title}”`, r.undo, async () => {
        await router.invalidate()
        if (wasOpen) await go(n.id)
      })
      if (wasOpen) navigate({ to: '/', replace: true })
    },
    async renameFolder(f) {
      const to = (await askText({ title: 'Rename or move folder', body: 'Use / for subfolders.', value: f.path, action: 'Save' }))?.replace(/^\/+|\/+$/g, '')
      if (!to || to === f.path) return
      const r = await renaming(f.path, 'folder', () => moveFolder({ data: { from: f.path, to } }), (x) => x.folder)
      if (!(await done(r)) || !r.ok) return
      linksToast(r.linksUpdated)
      setFolder(f.path, false)
      for (const a of ancestors(r.folder)) setFolder(a, true)
      // The open note moved with its folder.
      if (active && (active.folder === f.path || active.folder.startsWith(f.path + '/')))
        go(r.folder + active.id.slice(f.path.length))
    },
    async deleteFolder(f) {
      const n = countNotes(f)
      const inside = (path: string) => path === f.path || path.startsWith(f.path + '/')
      const holds = n ? ` and the ${n} ${n === 1 ? 'note' : 'notes'} in it` : ''
      // A channel's posts can't all come back (replies, reactions), so that one is asked first.
      if (
        tree.channels.some((c) => inside(c.folder)) &&
        !(await askConfirm({
          title: `Delete “${f.path}”${holds}?`,
          body: 'It has a channel. Undo brings back the notes, but replies and reactions on its posts may be lost.',
          action: 'Delete',
          destructive: true,
        }))
      )
        return
      const r = await deleteFolder({ data: f.path })
      if (!(await done(r)) || !r.ok) return
      const open = active && inside(active.folder) ? active.id : null
      toastDeleted(`Deleted “${f.name}”${holds}`, r.undo, async () => {
        await router.invalidate()
        if (open) await go(open)
      })
      if (open) navigate({ to: '/', replace: true })
    },
  }

  return { tree, root, folderNodes, channels, open, toggle, setFolder, full, showAll, active, actions, go }
}

export type Notes = ReturnType<typeof useNotes>

export function NotesSection({ notes }: { notes: Notes }) {
  const { tree, root, channels, open, toggle, setFolder, full, showAll, active, actions, go } = notes
  const list = useRef<HTMLDivElement>(null)
  const [sectionOpen, setSectionOpen] = useState(true)
  useEffect(() => setSectionOpen(localStorage.getItem(SECTION_KEY) !== '1'), [])
  const foldSection = (on: boolean) => {
    setSectionOpen(on)
    if (on) localStorage.removeItem(SECTION_KEY)
    else localStorage.setItem(SECTION_KEY, '1')
  }

  // ── Keyboard ──
  const items = () => [...(list.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [])]
  const focusItem = (el: HTMLElement | undefined) => {
    if (!el) return
    el.focus()
    el.scrollIntoView({ block: 'nearest' })
    // Moving onto a note opens it (the focus stays here, so the arrows keep working); not a post,
    // which opens in its channel, away from here.
    if (el.dataset.note && !tree.posts[el.dataset.note]) go(el.dataset.note)
  }
  const onListKey = (e: React.KeyboardEvent) => {
    const all = items()
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-item]')
    if (!el) return
    const i = all.indexOf(el)
    const folder = el.dataset.folder
    if (e.key === 'ArrowDown') focusItem(all[i + 1])
    else if (e.key === 'ArrowUp') focusItem(all[i - 1])
    else if (e.key === 'ArrowRight' && folder !== undefined) {
      if (open.has(folder)) focusItem(all[i + 1])
      else setFolder(folder, true)
    }
    else if (e.key === 'ArrowLeft') {
      if (folder !== undefined && open.has(folder)) setFolder(folder, false)
      else {
        const up = folder !== undefined ? parentOf(folder) : (el.dataset.parent ?? '')
        if (up) all.find((x) => x.dataset.folder === up)?.focus()
      }
    } else if (e.key === 'Home') focusItem(all[0])
    else if (e.key === 'End') focusItem(all[all.length - 1])
    else return
    e.preventDefault()
  }

  return (
    <Collapsible open={sectionOpen} onOpenChange={foldSection} asChild>
      <section data-notes-panel aria-label="Notes" className="flex flex-col">
      {/* Headed like "Channels": the name folds the tree away; today's note, new note and new folder beside it. */}
      <div className="flex items-center pr-2">
        <CollapsibleTrigger className={cn(sectionTrigger, 'flex-1')}>
          <ChevronRight className={sectionArrow} />
          Notes
        </CollapsibleTrigger>
        <div className="mt-4 mb-0.5 flex text-muted-foreground">
          <Button size="icon-sm" variant="ghost" title="Today’s note" aria-label="Today’s note" onClick={actions.today}>
            <CalendarDays />
          </Button>
          <Button size="icon-sm" variant="ghost" title="New note" aria-label="New note" onClick={() => actions.newNote('')}>
            <FilePlus />
          </Button>
          <Button size="icon-sm" variant="ghost" title="New folder" aria-label="New folder" onClick={() => actions.newFolder('')}>
            <FolderPlus />
          </Button>
        </div>
      </div>

      <CollapsibleContent>
      <div ref={list} onKeyDown={onListKey} role="tree" aria-label="Notes" className="pb-4">
        <FolderContents
          node={root}
          depth={0}
          open={open}
          toggle={toggle}
          full={full}
          showAll={showAll}
          activeId={active?.id}
          actions={actions}
          channels={channels}
          posts={tree.posts}
          inChannel={false}
        />
        {root.notes.length === 0 && root.folders.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            No notes here yet. Tap + to write one.
          </p>
        )}
      </div>
      <Link to="/trash" className={cn(rowBase, '-mt-3 mb-4 pl-3')} activeProps={{ 'data-current': true } as object}>
        <Trash2 className={sidebarIcon} />
        <span className="truncate">Trash</span>
      </Link>
      </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

type Actions = {
  isStarred: (kind: StarKind, ref: string) => boolean
  reminderOf: (noteId: string) => number | null
  remind: (noteId: string, dueAt: number | null) => void
  star: (kind: StarKind, ref: string, on: boolean) => void
  today: () => void
  newNote: (folder: string) => void
  newFolder: (inside: string) => void
  showAsChannel: (folder: string, on: boolean) => void
  openChannel: (name: string) => void
  openAsNote: (n: NoteRef) => void
  openFolder: (folder: string) => void
  renameNote: (n: NoteRef) => void
  moveNote: (n: NoteRef) => void
  copyLink: (n: NoteRef) => void
  deleteNote: (n: NoteRef) => void
  renameFolder: (f: Node) => void
  deleteFolder: (f: Node) => void
}

const countNotes = (f: Node): number => f.notes.length + f.folders.reduce((n, sub) => n + countNotes(sub), 0)

// The same height, size and colours as a channel's row (ChannelList.tsx): dimmed, white on hover, the accent when open.
const rowBase = cn(
  sidebarRow,
  'group mx-2 flex items-center gap-1.5 rounded-md pr-1 text-muted-foreground outline-none transition-colors select-none [-webkit-touch-callout:none] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[current]:bg-sidebar-accent data-[current]:text-sidebar-accent-foreground data-[menu]:bg-accent data-[pressed]:bg-accent',
)

/**
 * A row's menu, as a channel's (ChannelList.tsx): a long-press on a phone opens it in a sheet from
 * the bottom, a right-click opens it at the pointer. The tap that ends a long-press is swallowed
 * (useLongPress), so it doesn't also open the note or fold the folder. The row gets the ref, and
 * data-menu while its menu is open.
 */
function RowMenu<T extends HTMLElement>({
  model,
  children,
}: {
  model: MenuModel
  children: (ref: React.RefObject<T | null>, menuOpen: boolean) => React.ReactNode
}) {
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<T>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))
  // "Remind me" picked from the menu at the pointer, which closes as this opens.
  const [remind, setRemind] = useState(false)
  return (
    <>
      {children(ref, menu !== null || remind)}
      <MessageSheet
        model={model}
        open={menu === 'sheet' || remind}
        view={remind ? 'remind' : 'main'}
        onClose={() => {
          setMenu(null)
          setRemind(false)
        }}
      />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => setRemind(true)} />}
    </>
  )
}

const starAction = (kind: StarKind, ref: string, actions: Actions): MenuAction =>
  actions.isStarred(kind, ref)
    ? { label: 'Unstar', icon: <StarOff />, onSelect: () => actions.star(kind, ref, false) }
    : { label: 'Star', icon: <Star />, hint: 'Shown on top, in Starred', onSelect: () => actions.star(kind, ref, true) }

/** "Remind me", showing the time if set: the menu goes on to the times. */
export const remindAction = (dueAt: number | null): MenuAction => ({
  label: 'Remind me',
  icon: <AlarmClock />,
  hint: dueAt === null ? undefined : whenLabel(dueAt),
  remind: true,
  onSelect: () => {},
})

const folderMenu = (f: Node, channel: Channel | undefined, canBeChannel: boolean, actions: Actions): MenuModel => {
  const list: MenuAction[] = []
  if (channel) list.push({ label: `Open #${channel.name}`, icon: <Hash />, onSelect: () => actions.openChannel(channel.name) })
  list.push(
    { label: 'Open as page', icon: <FolderOpen />, hint: 'All its notes, with their first lines', onSelect: () => actions.openFolder(f.path) },
    { label: 'New note here', icon: <FilePlus />, onSelect: () => actions.newNote(f.path) },
    { label: 'New folder inside…', icon: <FolderPlus />, onSelect: () => actions.newFolder(f.path) },
  )
  if (channel ? !channel.fixed : canBeChannel)
    list.push({
      label: channel ? 'Show as folder' : 'Show as channel',
      icon: channel ? <Folder /> : <Hash />,
      onSelect: () => actions.showAsChannel(f.path, !channel),
    })
  list.push(
    starAction('folder', f.path, actions),
    { label: 'Rename or move…', icon: <Pencil />, onSelect: () => actions.renameFolder(f) },
    { label: 'Delete folder', icon: <Trash2 />, destructive: true, onSelect: () => actions.deleteFolder(f) },
  )
  const n = countNotes(f)
  return {
    title: channel ? `# ${channel.name}` : f.path,
    subtitle: [channel && f.path, `${n} ${n === 1 ? 'note' : 'notes'}`].filter(Boolean).join(' · '),
    actions: list,
    remind: null,
  }
}

const noteMenu = (n: NoteRef, isPost: boolean, actions: Actions): MenuModel => ({
  title: n.title,
  subtitle: n.folder || undefined,
  actions: [
    ...(isPost ? [{ label: 'Open as note', icon: <NotebookPen />, onSelect: () => actions.openAsNote(n) }] : []),
    starAction('note', n.id, actions),
    remindAction(actions.reminderOf(n.id)),
    { label: 'Rename…', icon: <Pencil />, onSelect: () => actions.renameNote(n) },
    { label: 'Move to folder…', icon: <FolderInput />, onSelect: () => actions.moveNote(n) },
    { label: 'Copy [[link]]', icon: <Link2 />, onSelect: () => actions.copyLink(n) },
    { label: 'Delete', icon: <Trash2 />, destructive: true, onSelect: () => actions.deleteNote(n) },
  ],
  remind: { dueAt: actions.reminderOf(n.id), set: (dueAt) => actions.remind(n.id, dueAt) },
})

export function FolderContents({
  node,
  depth,
  open,
  toggle,
  full,
  showAll,
  activeId,
  actions,
  channels,
  posts,
  inChannel,
  flat = false,
  details,
}: {
  node: Node
  depth: number
  open: Set<string>
  toggle: (path: string) => void
  full: Set<string>
  showAll: (path: string) => void
  activeId: string | undefined
  actions: Actions
  channels: Map<string, Channel>
  posts: Record<string, PostPlace>
  inChannel: boolean // node is a channel's folder or inside one
  flat?: boolean // Starred, Recent: its notes line up with the channels (no folder to sit under)
  details?: Map<string, string> // Recent: what to say after a note's name, by its id
}) {
  // The first SHOWN notes, plus the open note wherever it is in the list.
  const capped = !full.has(node.path) && node.notes.length > SHOWN
  const notes = capped ? node.notes.filter((n, i) => i < SHOWN || n.id === activeId) : node.notes
  const hidden = node.notes.length - notes.length
  return (
    <>
      {node.folders.map((f) => {
        const isOpen = open.has(f.path)
        const count = f.notes.length
        const channel = channels.get(f.path)
        const holdsChannel = [...channels.keys()].some((c) => c.startsWith(f.path + '/'))
        return (
          <div key={f.path} role="group">
            <RowMenu<HTMLDivElement> model={folderMenu(f, channel, !inChannel && !holdsChannel, actions)}>
              {(ref, menuOpen) => (
              <div
                ref={ref}
                data-menu={menuOpen ? '' : undefined}
                className={cn(rowBase, 'focus-within:bg-accent')}
                style={{ paddingLeft: `${0.5 + depth * 0.9}rem` }}
              >
                <button
                  data-item
                  data-hold
                  data-folder={f.path}
                  role="treeitem"
                  aria-expanded={isOpen}
                  onClick={() => toggle(f.path)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
                >
                  <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
                  {channel ? (
                    <Hash className={cn(sidebarIcon, 'opacity-80')} strokeWidth={2.25} aria-label="Channel" />
                  ) : isOpen ? (
                    <FolderOpen className={cn(sidebarIcon, 'opacity-80')} />
                  ) : (
                    <Folder className={cn(sidebarIcon, 'opacity-80')} />
                  )}
                  <span className="truncate">{f.name}</span>
                  {channel && channel.name !== f.name.toLowerCase() && (
                    <span className="truncate text-xs text-muted-foreground">#{channel.name}</span>
                  )}
                  {!isOpen && count > 0 && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
                </button>
                <button
                  onClick={() => actions.newNote(f.path)}
                  tabIndex={-1}
                  title={`New note in ${f.path}`}
                  aria-label={`New note in ${f.path}`}
                  className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground opacity-60 hover:bg-background hover:text-foreground md:opacity-0 md:group-hover:opacity-100"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
              )}
            </RowMenu>
            {isOpen && (
              <>
                <FolderContents
                  node={f}
                  depth={depth + 1}
                  open={open}
                  toggle={toggle}
                  full={full}
                  showAll={showAll}
                  activeId={activeId}
                  actions={actions}
                  channels={channels}
                  posts={posts}
                  inChannel={inChannel || !!channel}
                />
                {f.folders.length === 0 && f.notes.length === 0 && (
                  <p className="py-1 text-sm text-muted-foreground" style={{ paddingLeft: `${2.2 + depth * 0.9}rem` }}>
                    Empty
                  </p>
                )}
              </>
            )}
          </div>
        )
      })}
      {notes.map((n) => {
        const post = posts[n.id]
        const rowProps = {
          'data-item': true,
          'data-note': n.id,
          'data-parent': n.folder,
          'data-current': n.id === activeId ? '' : undefined,
          role: 'treeitem',
          'aria-current': n.id === activeId ? ('page' as const) : undefined,
          className: rowBase,
          style: { paddingLeft: flat ? '0.75rem' : `${0.5 + depth * 0.9 + 1.25}rem` },
        }
        const inside = (
          <>
            <FileText className={cn(sidebarIcon, 'opacity-80')} />
            <span className={cn('truncate', details && 'max-w-[58%] shrink-0')}>{n.title}</span>
            {details?.get(n.id) && <span className="ml-auto truncate pr-2 text-xs opacity-70">{details.get(n.id)}</span>}
          </>
        )
        return (
        <RowMenu<HTMLAnchorElement> key={n.id} model={noteMenu(n, !!post, actions)}>
          {(ref, menuOpen) => (
          <>
          {/* A post opens in its channel, at it (a thread's note, in its thread). */}
          {post ? (
            <Link
              {...channelLink(post.channel, post.thread ? post.id : undefined)}
              search={post.thread ? {} : { at: post.id }}
              hash={`m${post.id}`}
              {...rowProps}
              ref={ref}
              data-menu={menuOpen ? '' : undefined}
            >
              {inside}
            </Link>
          ) : (
            <Link to="/notes/$" params={{ _splat: noteSlug(n.id) }} search={{}} {...rowProps} ref={ref} data-menu={menuOpen ? '' : undefined}>
              {inside}
            </Link>
          )}
          </>
          )}
        </RowMenu>
        )
      })}
      {hidden > 0 && (
        <button
          data-item
          data-parent={node.path}
          onClick={() => showAll(node.path)}
          className={cn(rowBase, 'w-[calc(100%-1rem)] text-left text-sm')}
          style={{ paddingLeft: flat ? '0.75rem' : `${0.5 + depth * 0.9 + 1.25}rem` }}
        >
          {hidden} more…
        </button>
      )}
    </>
  )
}
