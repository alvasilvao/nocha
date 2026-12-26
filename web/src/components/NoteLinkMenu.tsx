// The menu of a [[link]] or a #tag in a note's text (a right-click, or a long-press on a phone): the note's own,
// after ways to open it. Anywhere else in the text the browser's menu stays (paste, spelling), and holding selects.
import { useRouter } from '@tanstack/react-router'
import { FilePlus, Hash, Link2, Maximize2, PanelRight } from 'lucide-react'
import { useState } from 'react'
import type { MenuModel } from '#/components/MessageMenu'
import type { NoteSession } from '#/components/NoteSession'
import { OpenMenu, menuAt } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import { noteMenu, useAllNotes } from '#/components/note-actions'
import { useTagActions } from '#/components/tag-menu'
import { useLongPress } from '#/hooks/use-long-press'
import { copy } from '#/lib/copy'
import { linkLabel, noteSlug, parseLink, resolveNote } from '#/lib/note-links'
import { tagPath } from '#/lib/tags'
import { isWide } from '#/lib/viewport'

type Pressed = { kind: 'note' | 'tag'; target: string; el: Element }

function pressedAt(target: Element): Pressed | null {
  const el = target.closest<HTMLElement>('.cm-wikilink, .cm-tag')
  if (el?.dataset.tag) return { kind: 'tag', target: el.dataset.tag, el }
  // [[#Heading]] is a place in this note, not another one.
  return el?.dataset.target && parseLink(el.dataset.target).note ? { kind: 'note', target: el.dataset.target, el } : null
}

type Session = Pick<NoteSession, 'openLink' | 'flush'>

export function NoteLinkMenu({ s, children }: { s: Session; children: React.ReactNode }) {
  // The one pressed stays while its menu closes.
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const [at, setAt] = useState<MenuAt>(null)
  const ref: React.RefObject<HTMLDivElement | null> = useLongPress<HTMLDivElement>(
    (_link, target, point) => {
      const p = target && pressedAt(target)
      if (!p) return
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
  const { target } = pressed
  const modelOf = (): MenuModel => {
    if (pressed.kind === 'tag')
      return {
        title: `#${target}`,
        actions: [{ label: 'Open the tag', icon: <Hash />, onSelect: () => router.history.push(tagPath(target)) }, ...tagActions(target)],
        remind: null,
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
          { label: 'Create the note', icon: <FilePlus />, onSelect: open },
          { label: 'Copy [[link]]', icon: <Link2 />, onSelect: () => void copy(`[[${target}]]`, 'Link') },
        ],
        remind: null,
      }
    const m = noteMenu(note, !!notes.tree.posts[note.id], notes.actions)
    return {
      ...m,
      actions: [
        ...(isWide()
          ? [
              { label: 'Open beside', icon: <PanelRight />, onSelect: open },
              { label: 'Open as the page', icon: <Maximize2 />, onSelect: () => void router.navigate({ to: '/notes/$', params: { _splat: noteSlug(note.id) }, search: {} }) },
            ]
          : [{ label: 'Open', icon: <Maximize2 />, onSelect: open }]),
        ...m.actions.filter((a) => a.label !== 'Open as note'),
      ],
    }
  }
  return <OpenMenu model={modelOf()} at={at} onClose={onClose} />
}
