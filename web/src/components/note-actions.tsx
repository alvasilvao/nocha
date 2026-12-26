// What can be done to a note or a folder (rename, move, star, remind, delete, show as a channel), and the menu
// that offers it: a long-press or a right-click on its row, or the row's ⋯ button. Used by a folder's page
// (routes/folders.$.tsx, the notes explorer), Recent (routes/recent.tsx), Starred (routes/starred.tsx) and my own sections (PanelSections.tsx).
import { useMatch, useNavigate, useRouter, useLoaderData } from '@tanstack/react-router'
import {
  AlarmClock,
  Ellipsis,
  FilePlus,
  Folder,
  FolderInput,
  FolderPlus,
  Hash,
  Link2,
  NotebookPen,
  Pencil,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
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
import { sectionActions } from '#/components/SectionDialogs'
import { putInSection } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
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
export type FolderRef = { name: string; path: string }

export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/** Whether a folder is `path`, or in it. */
const within = (folder: string, path: string) => folder === path || folder.startsWith(path + '/')

/** What the rows of notes and folders do, and what their menus need to know. */
export function useNotes(tree: Tree, stars: StarRef[]) {
  const navigate = useNavigate()
  const router = useRouter()
  // The note, or the folder's page, that's open: it follows a rename, and is left when it's deleted.
  const noteSlugOpen = useMatch({ from: '/notes/$', shouldThrow: false, select: (m) => m.params._splat })
  const folderSlugOpen = useMatch({ from: '/folders/$', shouldThrow: false, select: (m) => m.params._splat })
  const active = noteSlugOpen ? tree.notes.find((n) => noteSlug(n.id) === noteSlug(noteSlugOpen)) : undefined
  const activeFolder = folderSlugOpen ? tree.folders.find((f) => noteSlug(f) === noteSlug(folderSlugOpen)) : undefined
  const channels = useMemo(() => new Map(tree.channels.map((c) => [c.folder, c])), [tree.channels])
  const starred = useMemo(() => new Set(stars.map((s) => `${s.kind}:${s.ref}`)), [stars])
  const go = (id: string, isNew = false) =>
    navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: isNew ? { new: true } : {} })

  const createNote = async (folder: string) => {
    const r = await newUntitled({ data: folder })
    if (!r.ok) return toast.error(r.error)
    await go(r.id, true)
    void router.invalidate()
  }

  const createFolder = async (inside: string) => {
    const name = await askText({ title: inside ? `New folder in ${inside}` : 'New folder', action: 'Create' })
    if (!name) return
    // A new folder is a plain folder; its menu shows it as a channel.
    const r = await newFolder({ data: inside ? `${inside}/${name}` : name })
    if (!r.ok) return toast.error(r.error)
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

  // ── Long-press (right-click with a mouse) menus ──
  const openFolder = (path: string) => navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: (q) => ({ sort: (q as { sort?: 'name' }).sort }), replace: true })
  const countIn = (path: string) => tree.notes.filter((n) => within(n.folder, path)).length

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
    countIn,
    async leaveSection(section, item) {
      try {
        await putInSection({ data: { id: section.id, item, on: false } })
      } catch {
        return void toast.error('Couldn’t remove it from the section')
      }
      await router.invalidate()
    },
    newNote: createNote,
    newFolder: createFolder,
    showAsChannel,
    openChannel,
    openAsNote: (n) => go(n.id),
    showFolder: (path) => void navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: {} }),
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
      // What's open moved with its folder.
      if (active && within(active.folder, f.path)) go(r.folder + active.id.slice(f.path.length))
      if (activeFolder && within(activeFolder, f.path)) void openFolder(r.folder + activeFolder.slice(f.path.length))
    },
    async deleteFolder(f) {
      const n = countIn(f.path)
      const inside = (path: string) => within(path, f.path)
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
      if (activeFolder && inside(activeFolder)) void openFolder(parentOf(f.path))
    },
  }

  return { tree, channels, active, activeFolder, actions }
}

export type Notes = ReturnType<typeof useNotes>

type Actions = {
  isStarred: (kind: StarKind, ref: string) => boolean
  reminderOf: (noteId: string) => number | null
  remind: (noteId: string, dueAt: number | null) => void
  star: (kind: StarKind, ref: string, on: boolean) => void
  /** How many notes are in a folder, and the folders in it. */
  countIn: (path: string) => number
  leaveSection: (section: PanelSection, item: SectionItem) => void
  newNote: (folder: string) => void
  newFolder: (inside: string) => void
  showAsChannel: (folder: string, on: boolean) => void
  openChannel: (name: string) => void
  openAsNote: (n: NoteRef) => void
  /** Opens a folder's page ('' is All notes). */
  showFolder: (path: string) => void
  renameNote: (n: NoteRef) => void
  moveNote: (n: NoteRef) => void
  copyLink: (n: NoteRef) => void
  deleteNote: (n: NoteRef) => void
  renameFolder: (f: FolderRef) => void
  deleteFolder: (f: FolderRef) => void
}

/**
 * A row's menu, as a channel's (ChannelList.tsx): a long-press on a phone opens it in a sheet from
 * the bottom, a right-click opens it at the pointer. The tap that ends a long-press is swallowed
 * (useLongPress), so it doesn't also open the note or fold the folder. The row gets the ref, and
 * data-menu while its menu is open; `more` is a ⋯ button that opens the same menu, for a row with room for it.
 */
function RowMenu<T extends HTMLElement>({
  model,
  children,
}: {
  model: MenuModel
  children: (ref: React.RefObject<T | null>, menuOpen: boolean, more: React.ReactNode) => React.ReactNode
}) {
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<T>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))
  // "Remind me" picked from the menu at the pointer, which closes as this opens.
  const [remind, setRemind] = useState(false)
  return (
    <>
      {children(
        ref,
        menu !== null || remind,
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Actions for ${model.title}`}
          title="Actions"
          className="shrink-0 text-muted-foreground"
          onClick={(e) => {
            const at = e.currentTarget.getBoundingClientRect()
            setMenu(matchMedia('(pointer: coarse)').matches ? 'sheet' : { x: at.left, y: at.bottom })
          }}
        >
          <Ellipsis />
        </Button>,
      )}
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

/** A note's or a folder's star, a tap to put on or take off. */
export function StarButton({ kind, id, name, actions }: { kind: 'note' | 'folder'; id: string; name: string; actions: Actions }) {
  const on = actions.isStarred(kind, id)
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-pressed={on}
      aria-label={`Star ${name}`}
      title={on ? 'Unstar' : 'Star'}
      className={cn('shrink-0', on ? 'text-primary' : 'text-muted-foreground')}
      onClick={() => actions.star(kind, id, !on)}
    >
      <Star className={on ? 'fill-current' : undefined} />
    </Button>
  )
}

const starAction = (kind: StarKind, ref: string, actions: Actions): MenuAction =>
  actions.isStarred(kind, ref)
    ? { label: 'Unstar', icon: <StarOff />, onSelect: () => actions.star(kind, ref, false) }
    : { label: 'Star', icon: <Star />, hint: 'Kept in Starred', onSelect: () => actions.star(kind, ref, true) }

/** "Remind me", showing the time if set: the menu goes on to the times. */
export const remindAction = (dueAt: number | null): MenuAction => ({
  label: 'Remind me',
  icon: <AlarmClock />,
  hint: dueAt === null ? undefined : whenLabel(dueAt),
  remind: true,
  onSelect: () => {},
})

const folderMenu = (f: FolderRef, channel: Channel | undefined, canBeChannel: boolean, actions: Actions, inSection?: PanelSection): MenuModel => {
  const list: MenuAction[] = []
  if (channel) list.push({ label: `Open #${channel.name}`, icon: <Hash />, onSelect: () => actions.openChannel(channel.name) })
  list.push(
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
    ...sectionActions({ kind: 'folder', ref: f.path }, f.name, inSection, (s) => actions.leaveSection(s, { kind: 'folder', ref: f.path })),
    { label: 'Rename or move…', icon: <Pencil />, onSelect: () => actions.renameFolder(f) },
    { label: 'Delete folder', icon: <Trash2 />, destructive: true, onSelect: () => actions.deleteFolder(f) },
  )
  const n = actions.countIn(f.path)
  return {
    title: channel ? `# ${channel.name}` : f.path,
    subtitle: [channel && f.path, `${n} ${n === 1 ? 'note' : 'notes'}`].filter(Boolean).join(' · '),
    actions: list,
    remind: null,
  }
}

/** A folder's path, its last two names when it's deeper: "…/Boat/Costs". */
const shortPath = (path: string) => {
  const parts = path.split('/')
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : path
}

const noteMenu = (n: NoteRef, isPost: boolean, actions: Actions, inSection?: PanelSection): MenuModel => ({
  title: n.title,
  actions: [
    { label: shortPath(n.folder) || 'All notes', icon: <Folder />, group: 'In folder', onSelect: () => actions.showFolder(n.folder) },
    ...(isPost ? [{ label: 'Open as note', icon: <NotebookPen />, onSelect: () => actions.openAsNote(n) }] : []),
    starAction('note', n.id, actions),
    ...sectionActions({ kind: 'note', ref: n.id }, n.title, inSection, (s) => actions.leaveSection(s, { kind: 'note', ref: n.id })),
    remindAction(actions.reminderOf(n.id)),
    { label: 'Rename…', icon: <Pencil />, onSelect: () => actions.renameNote(n) },
    { label: 'Move to folder…', icon: <FolderInput />, onSelect: () => actions.moveNote(n) },
    { label: 'Copy [[link]]', icon: <Link2 />, onSelect: () => actions.copyLink(n) },
    { label: 'Delete', icon: <Trash2 />, destructive: true, onSelect: () => actions.deleteNote(n) },
  ],
  remind: { dueAt: actions.reminderOf(n.id), set: (dueAt) => actions.remind(n.id, dueAt) },
})

/** `inSection`: the row is in that section of the side panel. */
type RowProps<T> = { notes: Notes; inSection?: PanelSection; children: (ref: React.RefObject<T | null>, menuOpen: boolean, more: React.ReactNode) => React.ReactNode }

/** A note's row, with its menu. */
export function NoteMenu<T extends HTMLElement>({ note, notes, inSection, children }: RowProps<T> & { note: NoteRef }) {
  return (
    <RowMenu<T> model={noteMenu(note, !!notes.tree.posts[note.id], notes.actions, inSection)}>{children}</RowMenu>
  )
}

/** A folder's row, with its menu. A channel can't hold another: in one, or around one, there's no "Show as channel". */
export function FolderMenu<T extends HTMLElement>({ folder, notes, inSection, children }: RowProps<T> & { folder: FolderRef }) {
  const { channels, actions } = notes
  const nearChannel = [...channels.keys()].some((c) => within(c, folder.path) || within(folder.path, c))
  return (
    <RowMenu<T> model={folderMenu(folder, channels.get(folder.path), !nearChannel, actions, inSection)}>{children}</RowMenu>
  )
}
