// On a phone, the buttons just above the keyboard while a note is being written: what "/" lists on a
// computer (components/editor-actions.ts), a tap each.
import type { EditorView } from '@codemirror/view'
import { Calendar, CircleCheck, Heading, IndentDecrease, IndentIncrease, Link2, List, ListOrdered, Quote, Repeat, SquareCheck, Table } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { EDITOR_ACTIONS } from '#/components/editor-actions'

const ICONS: Record<string, typeof List> = {
  todo: CircleCheck,
  repeat: Repeat,
  checklist: SquareCheck,
  bullet: List,
  heading: Heading,
  link: Link2,
  indent: IndentIncrease,
  outdent: IndentDecrease,
  number: ListOrdered,
  quote: Quote,
  date: Calendar,
  table: Table,
}

/** How much of the window's bottom the keyboard covers (iOS draws it over the page). */
function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

export function EditorBar({ view }: { view: () => EditorView | null }) {
  const bottom = useKeyboardInset()
  // The floating mic moves up out of its way (FloatingMic.tsx).
  useEffect(() => {
    document.documentElement.dataset.editorBar = ''
    return () => void delete document.documentElement.dataset.editorBar
  }, [])
  return createPortal(
    <div
      role="toolbar"
      aria-label="Add to the note"
      style={{ bottom }}
      className="pointer-events-auto fixed inset-x-0 z-50 flex overflow-x-auto border-t bg-background px-1 py-1"
      // The editor keeps the focus, and the keyboard stays up.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      {EDITOR_ACTIONS.map((a) => {
        const Icon = ICONS[a.id]
        return (
          <button
            key={a.id}
            type="button"
            tabIndex={-1}
            aria-label={a.label}
            title={a.label}
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground active:bg-accent"
            onClick={() => {
              const v = view()
              if (v) a.run(v, true)
            }}
          >
            <Icon className="size-5" />
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
