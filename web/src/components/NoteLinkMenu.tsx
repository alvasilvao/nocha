// The menu of a [[link]], a web link (or a mail one, or one to a page of Nocha), a #tag, a ~channel or ~folder, or a file (a picture, a 📎) in a note's text (a right-click, or a long-press on a
// phone): the note's own, after ways to open it; a file's is file-menu.tsx. Anywhere else in the text the browser's menu stays (paste, spelling), and holding selects.
import { useRouter } from '@tanstack/react-router'
import { BookOpen, Copy, ExternalLink, FilePlus, Folder, Hash, Link2, Maximize2, PanelRight } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import type { MenuModel } from '#/components/MessageMenu'
import type { NoteSession } from '#/components/NoteSession'
import { OpenMenu, menuAt } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import { folderMenuOf, noteMenu, useAllNotes } from '#/components/note-actions'
import { fileMenu } from '#/components/file-menu'
import { domain } from '#/components/messages/message-actions'
import { useTagActions } from '#/components/tag-menu'
import { useLongPress } from '#/hooks/use-long-press'
import { openNochaLink, useOpenFile } from '#/hooks/use-open-note'
import { openPlace, usePlaces } from '#/hooks/use-places'
import { copy } from '#/lib/copy'
import { findShownFile } from '#/lib/find-file'
import { FILE_LINK, fileAt, mayBeFile } from '#/lib/note-files'
import type { ShownFile } from '#/lib/note-files'
import { linkLabel, noteSlug, parseLink, resolveNote } from '#/lib/note-links'
import { tagPath } from '#/lib/tags'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { isWide } from '#/lib/viewport'

type Pressed = { kind: 'note' | 'tag' | 'place' | 'link'; target: string; el: Element } | { kind: 'file'; file: ShownFile; el: Element }

/** What a click on a link opens (NoteEditor.tsx): the web, mail, or a page of Nocha. Nothing else (javascript:) gets a menu. */
const OPENS = /^(https?:|mailto:|\/(?![/\\]))/i

function pressedAt(target: Element): Pressed | null {
  const link = target.closest<HTMLAnchorElement>(FILE_LINK)
  const file = link && fileAt(link.pathname)
  if (file) return { kind: 'file', file, el: link }
  const el = target.closest<HTMLElement>('.cm-wikilink, .cm-mdlink, .cm-tag, .cm-place')
  if (el?.dataset.href) return OPENS.test(el.dataset.href) ? { kind: 'link', target: el.dataset.href, el } : null
  if (el?.dataset.tag) return { kind: 'tag', target: el.dataset.tag, el }
  if (el?.dataset.place) return { kind: 'place', target: el.dataset.place, el }
  // [[#Heading]] is a place in this note, not another one.
  return el?.dataset.target && parseLink(el.dataset.target).note ? { kind: 'note', target: el.dataset.target, el } : null
}

async function readLater(url: string) {
  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  try {
    if ((await enqueue({ kind: 'later-add', url })) === 'queued') return savedOffline('Saved to Read later on this device')
  } catch (e) {
    return failed(e, "Couldn't update Read later")
  }
  toast('Saved to Read later', { icon: '📖' })
}

type Session = Pick<NoteSession, 'openLink' | 'flush' | 'editor'>

export function NoteLinkMenu({ s, children }: { s: Session; children: React.ReactNode }) {
  // The one pressed stays while its menu closes.
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const [at, setAt] = useState<MenuAt>(null)
  const notes = useAllNotes().tree.notes
  const ref: React.RefObject<HTMLDivElement | null> = useLongPress<HTMLDivElement>(
    async (_link, target, point) => {
      let p = target && pressedAt(target)
      if (!p) return
      // [[report.pdf]], in a sentence or on the cursor's line: a file, not a note to write.
      if (p.kind === 'note') {
        const name = parseLink(p.target).note
        const file = mayBeFile(name) && !resolveNote(name, notes) ? await findShownFile(p.target) : null
        if (file) p = { kind: 'file', file, el: p.el }
      }
      // What's typed is saved first: renaming the note rewrites the link in this one's file.
      void s.flush()
      setPressed(p)
      setAt(menuAt(point))
    },
    // Lit is the wrapper (nothing to see): the editor keeps its own elements as it made them.
    (target): Element | null => (pressedAt(target) ? ref.current : null),
  )
  return (
    <>
      <div ref={ref} className="note-links contents">
        {children}
      </div>
      {pressed && <PressedMenu pressed={pressed} s={s} at={at} onClose={() => setAt(null)} />}
    </>
  )
}

function PressedMenu({ pressed, s, at, onClose }: { pressed: Pressed; s: Session; at: MenuAt; onClose: () => void }) {
  const router = useRouter()
  const notes = useAllNotes()
  const tagActions = useTagActions()
  const openFile = useOpenFile()
  const { find } = usePlaces()
  const modelOf = (): MenuModel => {
    if (pressed.kind === 'file') {
      const { file, el } = pressed
      const remove = () => {
        const undo = s.editor.current?.removeCard?.(el)
        if (!undo) return void toast.error('It isn’t in the note any more')
        toast(`Removed “${file.name}” from the note`, { duration: 10_000, action: { label: 'Undo', onClick: undo } })
      }
      return fileMenu(file, {
        beside: () => openFile(file, { target: el, metaKey: false, ctrlKey: false }),
        showFolder: notes.actions.showFolder,
        // One on a line of its own: not in a sentence, nor in a quote of another note.
        remove: el.matches(FILE_LINK) && !el.closest('.embed') ? remove : undefined,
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
      const page = target.startsWith('/')
      const mail = /^mailto:/i.test(target)
      const address = mail ? target.slice('mailto:'.length).split('?')[0] : target
      const group = page || mail ? address : domain(target)
      const open = () => (page ? void openNochaLink(router, target, { target: pressed.el, metaKey: false, ctrlKey: false }) : void window.open(target, '_blank', 'noopener,noreferrer'))
      return {
        title: group,
        subtitle: page || mail ? undefined : target,
        actions: [
          { label: mail ? 'Write an email' : 'Open link', icon: page ? <Maximize2 /> : <ExternalLink />, group, onSelect: open },
          ...(page || mail ? [] : [{ label: 'Save to Read later', icon: <BookOpen />, group, onSelect: () => void readLater(target) }]),
          { label: mail ? 'Copy email address' : 'Copy link address', icon: <Link2 />, group, onSelect: () => void copy(page ? location.origin + target : address, mail ? 'Address' : 'Link') },
        ],
        remind: null,
      }
    }
    if (pressed.kind === 'place') {
      const place = find(target)
      const group = place?.folder ?? 'Channel'
      const own = [
        ...(place ? [{ label: place.channel ? 'Open the channel' : 'Open the folder', icon: place.channel ? <ChannelIcon /> : <Folder />, group, onSelect: () => openPlace(router, place) }] : []),
        // A channel's notes, as files.
        ...(place?.channel && place.folder ? [{ label: 'Show in All notes', icon: <Folder />, group, onSelect: () => notes.actions.showFolder(place.folder!) }] : []),
        { label: 'Copy ~link', icon: <Copy />, group, onSelect: () => void copy(`~${target}`, 'Link') },
      ]
      const m = place?.folder ? folderMenuOf(place.folder, notes) : null
      return { title: `~${target}`, subtitle: place?.folder, actions: [...own, ...(m?.actions.filter((a) => !a.label.startsWith('Open ')) ?? [])], remind: null }
    }
    const name = parseLink(target).note
    // As a click on it would (hooks/use-open-note.ts): beside the page, or in the pane it's in.
    const open = () => s.openLink(target, { target: pressed.el, metaKey: false, ctrlKey: false })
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
  return <OpenMenu model={modelOf()} at={at} onClose={onClose} />
}
