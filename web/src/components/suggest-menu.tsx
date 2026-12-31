// The list under the cursor in a note ("/", [[, # and ~): the look of the app's other lists (Composer.tsx's
// commands), with the icons of the phone's button bar.
import { autocompletion } from '@codemirror/autocomplete'
import type { CompletionSource } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import { Calendar, CircleCheck, FileText, Hash, Heading, IndentDecrease, IndentIncrease, Link2, List, ListOrdered, Quote, Repeat, SlidersHorizontal, SquareCheck, Table } from 'lucide-react'
import { NoteMark } from '#/components/NoteMark'
import { FolderMark } from '#/components/FolderMark'
import { ProjectMark } from '#/components/ProjectMark'
import { ChannelIcon } from '#/components/ChannelIcon'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

/** By an action's id (editor-actions.ts), or `note`, `tag`, `channel` and `folder`: a suggestion's `type`. */
export const ICONS: Record<string, typeof List> = {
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
  template: FileText,
  properties: SlidersHorizontal,
  date: Calendar,
  table: Table,
  note: NoteMark,
  tag: Hash,
  channel: ChannelIcon,
  folder: FolderMark,
  project: ProjectMark,
}

const drawn = new Map<string, HTMLElement>()

/** The icon as plain DOM (the list isn't React's), drawn once and copied after. */
function icon(type: string | undefined) {
  const Icon = type ? ICONS[type] : undefined
  if (!type || !Icon) return null
  let el = drawn.get(type)
  if (!el) {
    el = document.createElement('span')
    el.className = 'cm-suggest-icon'
    el.setAttribute('aria-hidden', 'true')
    const root = createRoot(el)
    flushSync(() => root.render(<Icon size={16} />))
    drawn.set(type, el)
  }
  return el.cloneNode(true)
}

const LIST = '.cm-tooltip.cm-tooltip-autocomplete'

const look = EditorView.theme({
  [LIST]: {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
    overflow: 'hidden',
  },
  [`${LIST} > ul`]: { fontFamily: 'var(--font-body, inherit)', fontSize: '14px', maxHeight: '16rem', maxWidth: 'min(28rem, 95vw)', padding: '4px 0' },
  [`${LIST} > ul > li`]: { display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', lineHeight: '20px' },
  [`${LIST} > ul > li:hover`]: { backgroundColor: 'color-mix(in oklab, var(--accent) 50%, transparent)' },
  [`${LIST} > ul > li[aria-selected]`]: { background: 'var(--accent)', color: 'var(--accent-foreground)' },
  '.cm-suggest-icon': { flexShrink: '0', color: 'var(--muted-foreground)' },
  '.cm-suggest-icon svg': { display: 'block' },
  '.cm-completionLabel': { fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-completionMatchedText': { textDecoration: 'none' },
  '.cm-completionDetail': { marginLeft: '0', fontSize: '12px', fontStyle: 'normal', color: 'var(--muted-foreground)', overflow: 'hidden', textOverflow: 'ellipsis' },
})

export const suggestMenu = (sources: CompletionSource[]) => [
  autocompletion({ override: sources, icons: false, addToOptions: [{ render: (c) => icon(c.type), position: 20 }] }),
  look,
]
