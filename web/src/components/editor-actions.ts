// What can be added to a note, from the "/" menu (typing) and the button bar (phone): one list.
import { completionStatus, startCompletion } from '@codemirror/autocomplete'
import type { CompletionContext } from '@codemirror/autocomplete'
import { indentLess, indentMore } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { editProperties, frontmatterEnd } from '#/components/frontmatter'
import { ymd } from '#/lib/dates'
import { nextCheckItem, setBlock } from '#/lib/editor-blocks'
import type { BlockKind } from '#/lib/editor-blocks'

/** The cursor's line becomes that kind (`toggle`: or plain again), the cursor staying by its words. */
function block(view: EditorView, kind: BlockKind, toggle: boolean) {
  const at = view.state.selection.main.head
  const line = view.state.doc.lineAt(at)
  const next = setBlock(line.text, kind, toggle)
  const anchor = line.from + Math.max(0, Math.min(next.length, at - line.from + next.length - line.text.length))
  view.dispatch({ changes: { from: line.from, to: line.to, insert: next }, selection: { anchor }, userEvent: 'input.block' })
}

function insert(view: EditorView, text: string) {
  const { from, to } = view.state.selection.main
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.insert' })
}

export type EditorAction = { id: string; label: string; hint?: string; run: (view: EditorView, toggle: boolean) => void }

export const EDITOR_ACTIONS: EditorAction[] = [
  { id: 'todo', label: 'To-do', hint: 'Shows on To-do', run: (v, t) => block(v, 'todo', t) },
  {
    id: 'repeat',
    label: 'Repeating to-do',
    hint: 'Comes back when ticked',
    run: (v) => {
      block(v, 'todo', false)
      // The cursor stays before the rule, for the words.
      const at = v.state.selection.main.head
      const line = v.state.doc.lineAt(at)
      if (/🔁/u.test(line.text)) return
      v.dispatch({ changes: { from: line.to, insert: ` 🔁 every week 📅 ${ymd(new Date())}` }, selection: { anchor: at }, userEvent: 'input.insert' })
    },
  },
  { id: 'checklist', label: 'Checklist', hint: 'Ticks in the note only', run: (v, t) => block(v, 'check', t) },
  { id: 'bullet', label: 'Bullet list', run: (v, t) => block(v, 'bullet', t) },
  { id: 'heading', label: 'Heading', run: (v, t) => block(v, 'heading', t) },
  {
    id: 'link',
    label: 'Link to a note',
    run: (v) => {
      insert(v, '[[')
      startCompletion(v)
    },
  },
  { id: 'indent', label: 'Indent', run: (v) => void indentMore(v) },
  { id: 'outdent', label: 'Outdent', run: (v) => void indentLess(v) },
  { id: 'number', label: 'Numbered list', run: (v, t) => block(v, 'number', t) },
  { id: 'quote', label: 'Quote', run: (v, t) => block(v, 'quote', t) },
  {
    id: 'template',
    label: 'Template',
    hint: 'Another note’s text, filled in',
    run: (v) => {
      const { from } = v.state.selection.main
      insert(v, `${/^\S$/.test(v.state.sliceDoc(from - 1, from)) ? ' ' : ''}/template `)
      startCompletion(v)
    },
  },
  { id: 'properties', label: 'Properties', hint: 'Tags, aliases and your own', run: (v) => v.dispatch({ effects: editProperties.of(null) }) },
  { id: 'date', label: 'Today’s date', run: (v) => insert(v, ymd(new Date())) },
  {
    id: 'table',
    label: 'Table',
    run: (v) => {
      const line = v.state.doc.lineAt(v.state.selection.main.head)
      // On lines of its own, after a blank one, or markdown takes it as the paragraph's words.
      const before = line.text.trim() ? '\n\n' : line.number > 1 && v.state.doc.line(line.number - 1).text.trim() ? '\n' : ''
      v.dispatch({ selection: { anchor: line.to } })
      insert(v, `${before}| A | B |\n| --- | --- |\n|  |  |`)
    },
  },
]

/** Typing / at a line's start or after a space lists them; picking one replaces the typed "/…". */
export function slashCompletion(ctx: CompletionContext) {
  const m = ctx.matchBefore(/(?:^|\s)\/[\w-]*$/)
  if (!m || ctx.pos <= frontmatterEnd(ctx.state.doc)) return null
  for (let n: { name: string; parent: unknown } | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); n; n = n.parent as typeof n)
    if (/Code/.test(n.name)) return null
  const slash = m.from + m.text.indexOf('/')
  return {
    from: slash,
    options: EDITOR_ACTIONS.filter((a) => a.id !== 'indent' && a.id !== 'outdent').map((a, i) => ({
      label: '/' + a.id,
      displayLabel: a.label,
      type: a.id,
      detail: a.hint,
      // In the list's order until something is typed.
      boost: -i,
      apply: (view: EditorView, _c: unknown, from: number, to: number) => {
        view.dispatch({ changes: { from, to }, selection: { anchor: from } })
        a.run(view, false)
      },
    })),
    validFor: /^\/[\w-]*$/,
  }
}

/** What the lists open on: "/…", "[[…", or # and a letter. */
const SUGGESTS = /(?:(?:^|[\s(])\/[^\s~()[\]]*|(?:^|\s)\/template [^\n]*|\[\[[^\]\n|#]*|(?:^|[\s(])#[\p{L}\p{N}_/-]+)$/u

/** A list that closed because nothing matched comes back when the wrong letters are deleted (by itself only typing opens it). */
export const reopenOnDelete = EditorView.updateListener.of((u) => {
  if (!u.docChanged || !u.transactions.some((tr) => tr.isUserEvent('delete.backward')) || completionStatus(u.state)) return
  const { main } = u.state.selection
  if (!main.empty) return
  const line = u.state.doc.lineAt(main.head)
  if (SUGGESTS.test(line.text.slice(0, main.head - line.from))) startCompletion(u.view)
})

/** Enter in a checklist: the next item, or out of the list from an empty one. */
export function enterCheck(view: EditorView) {
  const { main } = view.state.selection
  if (!main.empty) return false
  const line = view.state.doc.lineAt(main.head)
  const next = nextCheckItem(line.text)
  if (next === null || main.head < line.from + line.text.search(next.includes('[') || /^\s*\S+\s+\[/.test(line.text) ? /\]/ : /\)/) + 1) return false
  if (next === '') view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: 'input' })
  else view.dispatch({ changes: { from: main.head, insert: '\n' + next }, selection: { anchor: main.head + 1 + next.length }, userEvent: 'input', scrollIntoView: true })
  return true
}
