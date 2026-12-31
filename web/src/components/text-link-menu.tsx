import { ProjectMark } from '#/components/ProjectMark'
// The menu of a link in a text: a [[link]], a web link (or a mail one, or one to a page of Nocha), a #tag, a ~channel or
// /folder, or a file. The same lines wherever the text is: a note or an article (NoteLinkMenu.tsx), or a post, before the
// post's own (MessageItem.tsx). A note's are its row's (note-actions.tsx), after ways to open it; a file's, file-menu.tsx.
import { useRouter } from '@tanstack/react-router'
import { Copy, FilePlus, Folder, Hash, Link2, Maximize2, PanelRight } from 'lucide-react'
import { FolderSign } from '#/components/FolderSign'
import { written } from '#/lib/place-links'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import type { MenuModel } from '#/components/MessageMenu'
import type { NoteSession } from '#/components/NoteSession'
import { folderMenuOf, noteMenu, useAllNotes } from '#/components/note-actions'
import { fileMenu } from '#/components/file-menu'
import { linkMenu } from '#/components/link-actions'
import { useTagActions } from '#/components/tag-menu'
import { openNochaLink, useOpenFile, useOpenLink } from '#/hooks/use-open-note'
import { openPlace, usePlaces } from '#/hooks/use-places'
import { copy } from '#/lib/copy'
import { findShownFile } from '#/lib/find-file'
import { FILE_LINK, fileAt, mayBeFile } from '#/lib/note-files'
import type { ShownFile } from '#/lib/note-files'
import { linkLabel, noteSlug, parseLink, resolveNote } from '#/lib/note-links'
import { tagPath } from '#/lib/tags'
import { linkKind } from '#/lib/nocha-links'
import { isWide } from '#/lib/viewport'

/** What was pressed in a text: a [[link]], a #tag, a ~place, a web link or a file. */
export type PressedLink = { kind: 'note' | 'tag' | 'place' | 'link'; target: string; el: Element } | { kind: 'file'; file: ShownFile; el: Element }

export function linkAt(target: Element): PressedLink | null {
  const link = target.closest<HTMLAnchorElement>(FILE_LINK)
  const file = link && fileAt(link.pathname)
  if (file) return { kind: 'file', file, el: link }
  // In the editor, or rendered (a saved article, its properties, a quote of another note).
  const el = target.closest<HTMLElement>('.cm-wikilink, .cm-mdlink, .cm-tag, .cm-place, .md a[href], .text-link')
  if (el?.dataset.note !== undefined) {
    const line = decodeURIComponent((el as HTMLAnchorElement).hash)
    return { kind: 'note', target: el.dataset.note + line, el }
  }
  const href = el?.dataset.href ?? (el?.dataset.tag || el?.dataset.place ? null : el?.getAttribute('href'))
  if (el && href) return linkKind(href) ? { kind: 'link', target: href, el } : null
  if (el?.dataset.tag) return { kind: 'tag', target: el.dataset.tag, el }
  if (el?.dataset.place) return { kind: 'place', target: el.dataset.place, el }
  // [[#Heading]] is a place in this note, not another one.
  return el?.dataset.target && parseLink(el.dataset.target).note ? { kind: 'note', target: el.dataset.target, el } : null
}

/** Where the text is: a note being edited (`flush`, `editor`), or a post (`messageId`). */
export type LinkSession = Partial<Pick<NoteSession, 'openLink' | 'flush' | 'editor'>> & { messageId?: number }

/** Hands the menu of the link pressed to `children`. Mount it only for a press (it follows all my notes), keyed by it. */
export function LinkMenuModel({ pressed: was, s = {}, children }: { pressed: PressedLink; s?: LinkSession; children: (m: MenuModel) => React.ReactNode }) {
  const router = useRouter()
  const notes = useAllNotes()
  const tagActions = useTagActions()
  const openFile = useOpenFile()
  const { find } = usePlaces()
  const openOwn = useOpenLink(notes.tree.notes)
  // [[report.pdf]], in a sentence or on the cursor's line: a file, not a note to write.
  const [asked] = useState(() => was.kind === 'note' && mayBeFile(parseLink(was.target).note) && !resolveNote(parseLink(was.target).note, notes.tree.notes))
  const [file, setFile] = useState<ShownFile | null>()
  useEffect(() => {
    if (asked && was.kind === 'note') void findShownFile(was.target).then(setFile, () => setFile(null))
  }, [asked, was])
  const pressed: PressedLink = file ? { kind: 'file', file, el: was.el } : was
  const modelOf = (): MenuModel => {
    if (pressed.kind === 'file') {
      const { file, el } = pressed
      const remove = () => {
        const undo = s.editor?.current?.removeCard?.(el)
        if (!undo) return void toast.error('It isn’t in the note any more')
        toast(`Removed “${file.name}” from the note`, { duration: 10_000, action: { label: 'Undo', onClick: undo } })
      }
      return fileMenu(file, {
        beside: () => openFile(file, { target: el, metaKey: false, ctrlKey: false }),
        showFolder: notes.actions.showFolder,
        // One on a line of its own: not in a sentence, nor in a quote of another note.
        remove: s.editor && el.matches(FILE_LINK) && !el.closest('.embed') ? remove : undefined,
      })
    }
    const { target } = pressed
    if (pressed.kind === 'tag')
      return {
        title: `#${target}`,
        actions: [{ label: 'Open the tag', icon: <Hash />, onSelect: () => void openNochaLink(router, tagPath(target), { target: pressed.el, metaKey: false, ctrlKey: false }) }, ...tagActions(target)],
        remind: null,
      }
    if (pressed.kind === 'link') {
      const m = linkMenu(target, {
        openPage: (href) => void openNochaLink(router, href, { target: pressed.el, metaKey: false, ctrlKey: false }),
        messageId: s.messageId,
        section: pressed.el.matches('.section-link') ? pressed.el : undefined,
      })
      return { title: m?.group ?? target, subtitle: m?.subtitle, actions: m?.actions ?? [], remind: null }
    }
    if (pressed.kind === 'place') {
      const place = find(target)
      if (place?.project) return {
        title: target,
        actions: [
          { label: 'Open project', icon: <ProjectMark />, onSelect: () => openPlace(router, place) },
          { label: 'Copy project reference', icon: <Copy />, onSelect: () => void copy(target, 'Project reference') },
        ],
        remind: null,
      }
      const group = place?.folder ?? 'Channel'
      const own = [
        ...(place ? [{ label: place.channel ? 'Open the channel' : 'Open the folder', icon: place.channel ? <ChannelIcon /> : <FolderSign aria-hidden folder={place.folder ?? ''} />, group, onSelect: () => openPlace(router, place) }] : []),
        // A channel's notes, as files.
        ...(place?.channel && place.folder ? [{ label: 'Show in All notes', icon: <Folder />, group, onSelect: () => notes.actions.showFolder(place.folder!) }] : []),
        { label: target.startsWith('/') ? 'Copy /link' : 'Copy ~link', icon: <Copy />, group, onSelect: () => void copy(written(target), 'Link') },
      ]
      const m = place?.folder ? folderMenuOf(place.folder, notes) : null
      return { title: written(target), subtitle: place?.folder, actions: [...own, ...(m?.actions.filter((a) => !a.label.startsWith('Open ')) ?? [])], remind: null }
    }
    const name = parseLink(target).note
    // As a click on it would (hooks/use-open-note.ts): beside the page, or in the pane it's in.
    const open = () => (s.openLink ?? openOwn)(target, { target: pressed.el, metaKey: false, ctrlKey: false })
    const note = resolveNote(name, notes.tree.notes)
    if (!note)
      return {
        title: linkLabel(target),
        subtitle: 'Not written yet',
        actions: [
          { label: 'Create the note', icon: <FilePlus />, group: name, onSelect: open },
          { label: 'Copy [[link]]', icon: <Link2 />, group: name, onSelect: () => void copy(`[[${target}]]`, 'Link') },
        ],
        remind: null,
      }
    // Its full path first: the text shows only the name.
    const group = note.id
    const m = noteMenu(note, !!notes.tree.posts[note.id], notes.actions)
    return {
      ...m,
      actions: [
        ...(isWide()
          ? [
              { label: 'Open beside', icon: <PanelRight />, group, onSelect: open },
              { label: 'Open full', icon: <Maximize2 />, group, onSelect: () => void router.navigate({ to: '/notes/$', params: { _splat: noteSlug(note.id) }, search: {} }) },
            ]
          : [{ label: 'Open', icon: <Maximize2 />, group, onSelect: open }]),
        ...m.actions.filter((a) => a.label !== 'Open as note'),
      ],
    }
  }
  return asked && file === undefined ? null : children(modelOf())
}
