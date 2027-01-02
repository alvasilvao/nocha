import { FolderSign } from '#/components/FolderSign'
// What can be done to a note or a folder (rename, move, star, remind, delete, show as a channel), and the menu
// that offers it: a long-press or a right-click on its row, or the row's ⋯ button. Used by a folder's page
// (routes/folders.$.tsx, the notes explorer), Starred (routes/starred.tsx) and my own sections (PanelSections.tsx).
import { useMatch, useNavigate, useRouter, useLoaderData } from '@tanstack/react-router'
import {
  AlarmClock,
  FilePlus,
  Folders,
  FolderInput,
  FolderPlus,
  Link2,
  NotebookPen,
  Pencil,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import { AllNotesMark } from '#/components/AllNotesMark'
import { FolderMark } from '#/components/FolderMark'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import { Button } from '#/components/ui/button'
import { pickFolder } from '#/components/FolderPicker'
import { askConfirm, askText } from '#/components/Ask'
import { toastDeleted } from '#/components/delete-toast'
import { whenAt } from '#/lib/dates'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { RowMenu } from '#/components/RowMenu'
import { notesIn } from '#/lib/folder-counts'
import { copy } from '#/lib/copy'
import { sideFile } from '#/lib/note-files'
import { noteHref, noteSlug } from '#/lib/note-links'
import { closeSide, moveSide, sideSlug } from '#/lib/note-list'
import type { NoteRef } from '#/lib/note-links'
import { draftKey, renaming, saveTyped } from '#/lib/note-sessions'
import { goBack } from '#/lib/page-transition'
import { deleteFolder, deleteNote, moveFolder, moveNote, newFolder, newUntitled, setChannel } from '#/functions/notes'
import { sectionActions } from '#/components/SectionDialogs'
import { useNewProject } from '#/hooks/use-new-project'
import { putInSection } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
import { setStarred } from '#/functions/sidebar'
import { useRemindNote } from '#/components/note-reminder'
import type { Star as StarRef, StarKind } from '#/functions/sidebar'
import type { PostPlace } from '#/functions/notes'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'
import { useChannelNamed } from '#/hooks/use-channel-named'
import { noteName } from '#/lib/post-title'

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
  const named = useChannelNamed()
  const projects = useLoaderData({ from: '__root__', select: (d) => d.projects })
  const canMakeProject = (path: string) => !!path && !projects?.some((p) => p.folder === path) && !tree.channels.some((c) => within(path, c.folder))
  // The note, or the folder's page, that's open: it follows a rename, and is left when it's deleted.
  const noteSlugOpen = useMatch({ from: '/notes/$', shouldThrow: false, select: (m) => m.params._splat })
  const folderSlugOpen = useMatch({ from: '/folders/$', shouldThrow: false, select: (m) => m.params._splat })
  const active = useMemo(() => {
    const slug = noteSlugOpen && noteSlug(noteSlugOpen)
    return slug ? tree.notes.find((n) => noteSlug(n.id) === slug) : undefined
  }, [noteSlugOpen, tree.notes])
  const activeFolder = folderSlugOpen ? tree.folders.find((f) => noteSlug(f) === noteSlug(folderSlugOpen)) : undefined
  const channels = useMemo(() => new Map(tree.channels.map((c) => [c.folder, c])), [tree.channels])
  const starred = useMemo(() => new Set(stars.map((s) => `${s.kind}:${s.ref}`)), [stars])
  // The one beside the page: it follows a rename and closes when it's deleted too.
  const beside = useLoaderData({ from: '__root__', select: (d) => d.side?.note?.id })
  const besideFile = useLoaderData({ from: '__root__', select: (d) => sideFile(d.side?.slug ?? '')?.path })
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
    if (on && r.channel) toast(`${folder} is ~${r.channel} now`, { action: { label: 'Open', onClick: () => openChannel(r.channel!) } })
    else if (!on) toast(`${folder} is a plain folder again`)
  }
  const openChannel = (name: string) => navigate(channelLink(name))

  // ── Long-press (right-click with a mouse) menus ──
  const openFolder = (path: string) => navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: (q) => ({ sort: (q as { sort?: 'name' }).sort }), replace: true })
  const countIn = (path: string) => notesIn(path, tree.notes)

  const done = async (r: { ok: true } | { ok: false; error: string }) => {
    if (!r.ok) {
      toast.error(r.error)
      return false
    }
    await router.invalidate()
    return true
  }
  const linksToast = (n: number) => n && toast(`Links updated in ${n} ${n === 1 ? 'note' : 'notes'}`)

  /** Gives a note another name or folder. Whether it went through. */
  const putNote = async (n: NoteRef, folder: string, title: string) => {
    const r = await renaming(n.id, 'note', () => moveNote({ data: { id: n.id, folder, title } }), (x) => x.id)
    if (!r.ok) {
      toast.error(r.error)
      return false
    }
    linksToast(r.linksUpdated)
    // There first: reloaded where it is, the page finds no note by the old name.
    if (n.id === active?.id) await navigate({ to: '/notes/$', params: { _splat: noteSlug(r.id) }, search: {}, state: true, replace: true })
    await router.invalidate()
    if (n.id === beside) moveSide(router, noteSlug(r.id))
    return true
  }

  const reminders = useLoaderData({ from: '__root__', select: (d) => d.noteReminders })
  const remind = useRemindNote()
  const newProject = useNewProject()

  const actions: Actions = {
    named,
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
    newProject,
    showAsChannel,
    openChannel,
    openAsNote: (n) => go(n.id),
    showFolder: (path) => void navigate({ to: '/folders/$', params: { _splat: noteSlug(path) }, search: {} }),
    putNote,
    async renameNote(n) {
      const title = await askText({ title: 'Rename note', value: n.title, action: 'Rename' })
      if (title && title !== n.title) await putNote(n, n.folder, title)
    },
    async moveNote(n) {
      const folder = await pickFolder(n.title, n.folder)
      if (folder !== null) await putNote(n, folder, n.title)
    },
    copyUrl: (n) => void copy(location.origin + noteHref(n.id), 'Link'),
    copyLink: (n) => void copy(`[[${n.title}]]`, '[[Link]]'),
    async deleteNote(n) {
      // Saved first, so Undo brings back what's on screen.
      if (!(await saveTyped(n.id))) return void toast.error('Not deleted: what you last typed in this note isn’t saved yet')
      const r = await deleteNote({ data: n.id })
      if (!r.ok) return void toast.error(r.error)
      localStorage.removeItem(draftKey(n.id))
      const wasOpen = n.id === active?.id
      toastDeleted(`Deleted “${n.title}”`, r.undo, async () => {
        await router.invalidate()
        if (wasOpen) await go(n.id)
      })
      const unlessBeside = () => sideSlug(router) === noteSlug(n.id) && closeSide(router)
      if (wasOpen) {
        // Back where it was opened from (lib/page-transition.ts), as the ‹ arrow would; a list with this note beside it: without it.
        const off = router.subscribe('onResolved', () => {
          off()
          unlessBeside()
          // Only there: reloaded here, the page says there's no such note.
          void router.invalidate()
        })
        return goBack(router, 'arrow')
      }
      unlessBeside()
      await router.invalidate()
    },
    async renameFolder(f) {
      const to = (await askText({ title: 'Rename or move folder', body: 'Use / for subfolders.', value: f.path, action: 'Save' }))?.replace(/^\/+|\/+$/g, '')
      if (!to || to === f.path) return
      const r = await renaming(f.path, 'folder', () => moveFolder({ data: { from: f.path, to } }), (x) => x.folder)
      if (!(await done(r)) || !r.ok) return
      linksToast(r.linksUpdated)
      // What's open moved with its folder.
      if (active && within(active.folder, f.path)) go(r.folder + active.id.slice(f.path.length))
      if (beside && within(parentOf(beside), f.path)) moveSide(router, noteSlug(r.folder + beside.slice(f.path.length)))
      if (activeFolder && within(activeFolder, f.path)) void openFolder(r.folder + activeFolder.slice(f.path.length))
    },
    async deleteFolder(f) {
      const n = countIn(f.path)
      const inside = (path: string) => within(path, f.path)
      const holds = n ? ` and the ${n} ${n === 1 ? 'note' : 'notes'} in it` : ''
      const its = (projects ?? []).filter((p) => inside(p.folder)).map((p) => p.name)
      const warnings = [
        tree.channels.some((c) => inside(c.folder)) && 'It has a channel. Undo brings back the notes, but replies and reactions on its posts may be lost.',
        its.length > 0 && `${its.length === 1 ? 'The project' : 'The projects'} ${its.join(', ')} will have no notes. Undo brings them back, or delete ${its.length === 1 ? 'it' : 'them'} under Projects.`,
      ].filter(Boolean)
      // A channel's posts can't all come back (replies, reactions), and a project needs its folder, so those are asked first.
      if (
        warnings.length > 0 &&
        !(await askConfirm({
          title: `Delete “${f.path}”${holds}?`,
          body: warnings.join(' '),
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
      else if (beside && inside(parentOf(beside))) closeSide(router)
    },
  }

  return { tree, stars, channels, active, activeFolder, beside, besideFile, actions, canMakeProject }
}

export type Notes = ReturnType<typeof useNotes>

/** useNotes with the root's tree and stars, for a page that has neither at hand. */
export function useAllNotes() {
  const { notesTree, stars } = useLoaderData({ from: '__root__' })
  return useNotes(notesTree, stars)
}

type Actions = {
  /** A channel in words: ~football, or a DM's agent. */
  named: (channel: string) => string
  isStarred: (kind: StarKind, ref: string) => boolean
  reminderOf: (noteId: string) => number | null
  remind: (noteId: string, dueAt: number | null) => void
  star: (kind: StarKind, ref: string, on: boolean) => void
  /** How many notes are in a folder, and the folders in it. */
  countIn: (path: string) => number
  leaveSection: (section: PanelSection, item: SectionItem) => void
  newNote: (folder: string) => void
  newFolder: (inside: string) => void
  newProject: (folder: string) => void
  showAsChannel: (folder: string, on: boolean) => void
  openChannel: (name: string) => void
  openAsNote: (n: NoteRef) => void
  /** Opens a folder's page ('' is All notes). */
  showFolder: (path: string) => void
  /** Gives a note another name or folder. Whether it went through. */
  putNote: (n: NoteRef, folder: string, title: string) => Promise<boolean>
  renameNote: (n: NoteRef) => void
  moveNote: (n: NoteRef) => void
  /** Its address, to open it from anywhere. */
  copyUrl: (n: NoteRef) => void
  /** `[[Its name]]`, to paste in another note. */
  copyLink: (n: NoteRef) => void
  deleteNote: (n: NoteRef) => void
  renameFolder: (f: FolderRef) => void
  deleteFolder: (f: FolderRef) => void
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
  hint: dueAt === null ? undefined : whenAt(dueAt),
  remind: true,
  onSelect: () => {},
})

const folderMenu = (f: FolderRef, channel: Channel | undefined, canBeChannel: boolean, project: boolean, actions: Actions, inSection?: PanelSection): MenuModel => {
  const list: MenuAction[] = []
  if (channel) list.push({ label: `Open ${actions.named(channel.name)}`, icon: <ChannelIcon />, onSelect: () => actions.openChannel(channel.name) })
  list.push(
    { label: 'New note here', icon: <FilePlus />, onSelect: () => actions.newNote(f.path) },
    { label: 'New folder inside…', icon: <FolderPlus />, onSelect: () => actions.newFolder(f.path) },
  )
  if (project) list.push({ label: 'Create project…', icon: <Folders />, onSelect: () => actions.newProject(f.path) })
  if (channel ? !channel.fixed : canBeChannel)
    list.push({
      label: channel ? 'Show as folder' : 'Show as channel',
      icon: channel ? <FolderMark /> : <ChannelIcon />,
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
    title: channel ? actions.named(channel.name) : f.path,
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

export const noteMenu = (n: NoteRef, isPost: boolean, actions: Actions, inSection?: PanelSection): MenuModel => ({
  title: noteName(n.title),
  actions: [
    { label: shortPath(n.folder) || 'All notes', icon: n.folder ? <FolderSign aria-hidden folder={n.folder} /> : <AllNotesMark />, group: 'In folder', onSelect: () => actions.showFolder(n.folder) },
    ...(isPost ? [{ label: 'Open as note', icon: <NotebookPen />, onSelect: () => actions.openAsNote(n) }] : []),
    starAction('note', n.id, actions),
    ...sectionActions({ kind: 'note', ref: n.id }, n.title, inSection, (s) => actions.leaveSection(s, { kind: 'note', ref: n.id })),
    remindAction(actions.reminderOf(n.id)),
    { label: 'Rename…', icon: <Pencil />, onSelect: () => actions.renameNote(n) },
    { label: 'Move to folder…', icon: <FolderInput />, onSelect: () => actions.moveNote(n) },
    { label: 'Copy link', icon: <Link2 />, onSelect: () => actions.copyUrl(n) },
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

/** A folder's menu. A channel can't hold another: in one, or around one, there's no "Show as channel". */
export function folderMenuOf(path: string, { channels, actions, canMakeProject }: Notes, inSection?: PanelSection) {
  const nearChannel = [...channels.keys()].some((c) => within(c, path) || within(path, c))
  return folderMenu({ name: path.slice(path.lastIndexOf('/') + 1), path }, channels.get(path), !nearChannel, canMakeProject(path), actions, inSection)
}

/** A folder's row, with its menu. */
export function FolderMenu<T extends HTMLElement>({ folder, notes, inSection, children }: RowProps<T> & { folder: FolderRef }) {
  return (
    <RowMenu<T> model={folderMenuOf(folder.path, notes, inSection)}>{children}</RowMenu>
  )
}
