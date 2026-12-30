// Live preview for the note editor, as in Obsidian: the text stays the exact markdown of the file,
// but its marks are drawn, not shown. Checkboxes (`- [ ]`) are round ticks like on the To-do page,
// tap to tick; bullets (`-`) are dots. On lines the cursor isn't on, `## `, `**`, `~~`, backticks,
// the brackets of [[links]] (and a link's target when it has a name: [[Feeds/…|#cycling]] reads
// "~cycling") and of [links](…) are hidden too. The cursor's line shows them, to edit them.
// A bullet that starts with a time ("- 20:27 …", what's jotted down in a day's note) is an entry: the time, small
// and grey, in the dot's place. A `# Title` that only says the note's name again isn't shown. Ticking a to-do moves it to the
// end of its list, where the ticked ones fold into one "✓ 3 done" line (tap to show them), and
// items with nothing in them (a left-over `- `) are hidden unless the cursor is on them.
// A to-do's details (`📅 2026-12-20`, `🔔 30m`, `✅ 2026-12-19`: lib/todo-fields.ts) are small
// chips off the cursor's line; tapping one, or the 📅 button at the end of the open to-do the cursor
// is on, opens the to-do's editor (onEditTodo: NoteEditor shows TodoSheet).
// A code block is a box, `---` a rule. (Tables and callouts, whole blocks: embeds.ts.)
import { syntaxTree } from '@codemirror/language'
import { StateField } from '@codemirror/state'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { FootnoteNumber, footnotesOf } from '#/components/footnotes'
import { frontmatterEnd } from '#/components/frontmatter'
import { FOOTNOTE_WORDS } from '#/lib/footnotes'
import { goesToPage } from '#/lib/nocha-links'
import { parseLink, resolveNote, unmarked } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { quoteAround } from '#/lib/quote'
import { INLINE_TAG, cleanTag } from '#/lib/tags'
import { placeName, placesIn, written } from '#/lib/place-links'
import type { FindPlace } from '#/lib/place-links'
import { CHECK_ITEM, STATUS_ITEM } from '#/lib/editor-blocks'
import { doneTarget, isEmptyItem } from '#/lib/task-lines'
import { ymd } from '#/lib/dates'
import { isClosed, markDoneOn, nextTodo, parseTodo, statusOf, todoChips } from '#/lib/todo-fields'
import type { TodoStatus } from '#/lib/todo-fields'
import { newElement } from '#/lib/new-element'

/** A to-do's detail as a chip ("📅 Today 14:00", "🔔 30 min"); a tap opens its editor. */
class FieldChip extends WidgetType {
  constructor(
    readonly label: string,
    readonly look: string,
  ) {
    super()
  }
  eq(other: FieldChip) {
    return other.label === this.label && other.look === this.look
  }
  toDOM() {
    const el = newElement('span')
    el.className = `cm-todo-chip ${this.look}`
    el.setAttribute('role', 'button')
    el.textContent = this.label
    return el
  }
  ignoreEvent() {
    return false // the editor's mousedown handler opens the to-do
  }
}

/** The 📅 at the end of the open to-do the cursor is on: opens its editor, to give it a day or time. */
class PlaceName extends WidgetType {
  constructor(readonly name: string) {
    super()
  }
  eq(other: PlaceName) {
    return other.name === this.name
  }
  toDOM() {
    const el = newElement('span')
    el.className = 'cm-place'
    el.dataset.place = this.name
    el.textContent = written(this.name)
    return el
  }
  // The editor's own handlers open it.
  ignoreEvent() {
    return false
  }
}

class EditButton extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const el = newElement('span')
    el.className = 'cm-todo-edit'
    el.setAttribute('role', 'button')
    el.setAttribute('aria-label', 'Day, time and notification')
    el.textContent = '📅'
    return el
  }
  ignoreEvent() {
    return false
  }
}
const editButton = Decoration.widget({ widget: new EditButton(), side: 1 })

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    /** A checklist's `( )`, square: not a to-do. */
    readonly list = false,
    /** A to-do's: in progress and cancelled have their own look. */
    readonly status: TodoStatus = checked ? 'done' : 'open',
  ) {
    super()
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.list === this.list && other.status === this.status
  }
  toDOM() {
    const box = newElement('span')
    box.className = `cm-task${this.list ? ' cm-task-list' : ''}${this.status === 'done' ? ' cm-task-checked' : this.status === 'open' ? '' : ` todo-${this.status}`}`
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.setAttribute('aria-label', this.list ? 'Checklist item' : { open: 'To do', doing: 'In progress', done: 'Done', cancelled: 'Cancelled' }[this.status])
    if (this.status === 'done') box.textContent = '✓'
    return box
  }
  ignoreEvent() {
    return false // the editor's mousedown handler ticks it
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dot = newElement('span')
    dot.className = 'cm-bullet'
    dot.textContent = '•'
    return dot
  }
}

const footnoteText = Decoration.mark({ class: 'cm-footnote-text' })
const footnoteLine = Decoration.line({ class: 'cm-footnote-line' })
const hide = Decoration.replace({})
const bullet = Decoration.replace({ widget: new BulletWidget() })
const doneLine = Decoration.line({ class: 'cm-task-line-done' })
// An item's text starts a step in for each list it's in (--list-step in styles.css, as in rendered text), and its wrapped
// lines under it, not under its dot, number or checkbox. The spaces it's written with take that room.
const stepped = <T>(make: (steps: number) => T) => {
  const made: T[] = []
  return (steps: number) => (made[steps] ??= make(steps))
}
const itemLine = stepped((steps) => Decoration.line({ class: 'cm-item-line', attributes: { style: `--steps: ${steps}` } }))
const indent = stepped((steps) => Decoration.mark({ class: 'cm-indent', attributes: { style: `--steps: ${steps}` } }))
const numberMark = Decoration.mark({ class: 'cm-number' })
// A list straight after a paragraph (no blank line between, as a to-do typed or added at the end of
// the note under some text) starts a line lower, as if there were one: the file stays as it is.
const listStart = Decoration.line({ class: 'cm-list-start' })
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/
const HEADING = /^#{1,6}(?:\s|$)/
/** [text](address): underlined, or a pill if it goes to another page of Nocha's. `raw`: on the cursor's line, as it's written. */
const mdLink = (href: string, raw = false) => Decoration.mark({ class: goesToPage(href) ? 'cm-mdlink cm-page-link' : 'cm-mdlink', attributes: { 'data-href': href, ...(raw && { 'data-unmarked': '' }) } })
const wikiMark = Decoration.mark({ class: 'cm-wikilink-mark' })
const timeMark = Decoration.mark({ class: 'cm-time entry-time' })
const blockIdMark = Decoration.mark({ class: 'cm-block-id' })
const quoteLine = Decoration.line({ class: 'cm-quote-line' })
// Headings and blank lines are marked for posts, which space them as a rendered post (styles.css).
const headingLines = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `cm-h${level}` }))
const blankLine = Decoration.line({ class: 'cm-blank' })
// Right under a heading, which has its own room.
const blankUnderHeading = Decoration.line({ class: 'cm-blank cm-blank-tight' })
const codeLine = Decoration.line({ class: 'cm-code-line' })
const codeStart = Decoration.line({ class: 'cm-code-start' })
const codeEnd = Decoration.line({ class: 'cm-code-end' })
const fenceLine = Decoration.line({ class: 'cm-code-fence' })
const ruleLine = Decoration.line({ class: 'cm-rule' })
const entryLine = Decoration.line({ class: 'cm-entry' })
const titleLine = Decoration.line({ class: 'cm-title-line' })

// Hidden empty items cover whole lines (line breaks included), so they live in a state
// field rather than the view plugin. They go by the selection, not focus: the line you were on
// stays as it was when you leave the editor.
const lineFolds = StateField.define<DecorationSet>({
  create: (state) => folds(state),
  update: (v, tr) => (tr.docChanged || tr.selection ? folds(tr.state) : v),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
})

function folds(state: EditorState) {
  const { doc } = state
  const lines = doc.toString().split('\n')
  const selected = new Set<number>() // 0-based
  for (const r of state.selection.ranges)
    for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) selected.add(n - 1)
  const decos: Range<Decoration>[] = []
  lines.forEach((text, i) => {
    if (!isEmptyItem(text) || selected.has(i) || lines.length === 1) return
    const line = doc.line(i + 1)
    // The line and the break before it (after it, for the first line).
    if (i > 0) decos.push(Decoration.replace({}).range(line.from - 1, line.to))
    else decos.push(Decoration.replace({}).range(line.from, line.to + 1))
  })
  return Decoration.set(decos, true)
}

/** Lines with the cursor (or a selection) on them, while the editor has focus. */
function activeLines(view: EditorView) {
  const lines = new Set<number>()
  if (!view.hasFocus) return lines
  for (const r of view.state.selection.ranges) {
    const a = view.state.doc.lineAt(r.from).number
    const b = view.state.doc.lineAt(r.to).number
    for (let n = a; n <= b; n++) lines.add(n)
  }
  return lines
}

/** The lines of a `# Title` at the top that says `title`, the name already over the note, and the blank ones under it. */
export function titleLines(doc: Text, after: number, title: string | undefined): number[] {
  if (!title) return []
  let n = after ? doc.lineAt(after).number + 1 : 1
  while (n <= doc.lines && !doc.line(n).text.trim()) n++
  const m = n <= doc.lines ? /^#\s+(.*?)\s*$/.exec(doc.line(n).text) : null
  if (m?.[1].toLowerCase() !== title.trim().toLowerCase()) return []
  const lines = [n]
  while (++n <= doc.lines && !doc.line(n).text.trim()) lines.push(n)
  // Nothing under it: it stays, to have something to write under.
  return n > doc.lines ? [] : lines
}

function build(view: EditorView, notes: NoteRef[], find: FindPlace, title?: string) {
  const { state } = view
  const active = activeLines(view)
  const shown = (pos: number) => active.has(state.doc.lineAt(pos).number)
  const decos: Range<Decoration>[] = []
  const atomic: Range<Decoration>[] = []
  // "20:27 we're packing": the time an item starts with.
  const timeAt = (pos: number) => /^\d{1,2}:\d{2}(?= )/.exec(state.sliceDoc(pos, pos + 6))?.[0].length ?? 0
  const stamp = (pos: number) => {
    const n = timeAt(pos)
    if (n) decos.push(timeMark.range(pos, pos + n))
  }

  const today = ymd(new Date())
  // A to-do's details, from `from` (after its checkbox) to the end of its line: chips, or on the
  // cursor's line the text as it is and, for an open one, the 📅 button.
  const todoFields = (from: number, to: number, checked: boolean) => {
    if (shown(from)) {
      if (!checked && to > from) decos.push(editButton.range(to))
      return
    }
    const text = state.sliceDoc(from, to)
    for (const c of todoChips(text, today, checked)) {
      const range = (c.label ? Decoration.replace({ widget: new FieldChip(c.label, c.look) }) : hide).range(from + c.from, from + c.to)
      decos.push(range)
      atomic.push(range)
    }
  }

  // Where the quote on line `n` is from, for a click on it (link-press.ts). Not with the cursor in it, being edited, nor
  // on its last line: its link is there, and beside it a click puts the cursor.
  let quote: ReturnType<typeof quoteAround> = null
  const quotedFrom = (n: number) => {
    if (!quote || n < quote.start || n > quote.end) quote = quoteAround((i) => state.doc.line(i).text, state.doc.lines, n)
    if (!quote || n === quote.end) return null
    for (const a of active) if (a >= quote.start && a <= quote.end) return null
    return quote.source
  }

  // The frontmatter isn't markdown: frontmatter.ts draws it.
  const body = frontmatterEnd(state.doc)
  const named = titleLines(state.doc, body, title)
  const unnamed = named.some((n) => active.has(n)) ? [] : named
  for (const { from: visibleFrom, to } of view.visibleRanges) {
    const from = Math.max(visibleFrom, body)
    if (from > to) continue
    for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
      const line = state.doc.line(n)
      if (unnamed.includes(n)) decos.push(titleLine.range(line.from))
      else if (!line.text.trim() && !active.has(n) && !inCode(state, line.from)) decos.push((n > 1 && HEADING.test(state.doc.line(n - 1).text) ? blankUnderHeading : blankLine).range(line.from))
    }
    syntaxTree(state).iterate({
      from,
      to,
      enter: (n) => {
        if (body && n.to <= body) return false
        switch (n.name) {
          case 'ATXHeading1':
          case 'ATXHeading2':
          case 'ATXHeading3':
          case 'ATXHeading4':
          case 'ATXHeading5':
          case 'ATXHeading6':
            decos.push(headingLines[Number(n.name.slice(-1)) - 1].range(state.doc.lineAt(n.from).from))
            return
          case 'ListMark': {
            const task = n.node.nextSibling
            const marker = task?.name === 'Task' ? task.firstChild : null
            const line = state.doc.lineAt(n.from)
            const top = n.from === line.from
            let depth = 0
            for (let p = n.node.parent?.parent?.parent; p; p = p.parent) if (p.name === 'ListItem') depth++
            const lead = state.sliceDoc(line.from, n.from)
            // Not in a quote, which has its bar.
            const inStep = !lead.trim()
            const step = () => {
              if (!inStep) return
              decos.push(itemLine(depth + 1).range(line.from))
              if (lead) decos.push(indent(depth).range(line.from, n.from))
            }
            if (top && line.number > 1) {
              const prev = state.doc.line(line.number - 1).text
              if (prev.trim() && !LIST_ITEM.test(prev) && !HEADING.test(prev)) decos.push(listStart.range(line.from))
            }
            const item = marker ? null : (CHECK_ITEM.exec(line.text) ?? STATUS_ITEM.exec(line.text))
            // The box must be this mark's: `- ( ) milk`, from the mark to the space after `)`.
            if (item && line.from + item[1].search(/\S/) === n.from) {
              const list = item[3][0] === ')'
              const status = list ? undefined : statusOf(item[2])
              const checked = status ? isClosed(status) : item[2] !== ' '
              const start = /\d/.test(state.sliceDoc(n.from, n.to)) ? line.from + item[1].length - 1 : n.from
              const end = line.from + item[1].length + 2 + (/^.\s/.test(item[3]) ? 1 : 0)
              const r = Decoration.replace({ widget: new CheckboxWidget(checked, list, status) }).range(start, end)
              decos.push(r)
              atomic.push(r)
              if (checked) decos.push(doneLine.range(line.from))
              step()
              if (start !== n.from) decos.push(numberMark.range(n.from, start))
              if (!list) {
                stamp(end)
                todoFields(end, line.to, checked)
              }
            } else if (marker?.name === 'TaskMarker') {
              // `- [ ] ` (the space too) is one round checkbox; `1. [ ]` keeps its number.
              const checked = /x/i.test(state.sliceDoc(marker.from, marker.to))
              const start = /\d/.test(state.sliceDoc(n.from, n.to)) ? marker.from : n.from
              const end = state.sliceDoc(marker.to, marker.to + 1) === ' ' ? marker.to + 1 : marker.to
              const r = Decoration.replace({ widget: new CheckboxWidget(checked) }).range(start, end)
              decos.push(r)
              atomic.push(r)
              if (checked) decos.push(doneLine.range(line.from))
              step()
              if (start !== n.from) decos.push(numberMark.range(n.from, start))
              stamp(end)
              todoFields(end, line.to, checked)
            } else if (/^[-*+]$/.test(state.sliceDoc(n.from, n.to))) {
              // `- ` (with its space) is one dot, or nothing before an entry's time.
              const end = state.sliceDoc(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to
              const time = top ? timeAt(end) : 0
              const r = (time ? hide : bullet).range(n.from, end)
              decos.push(r)
              atomic.push(r)
              if (time) decos.push(entryLine.range(line.from), timeMark.range(end, end + time + 1))
              else {
                step()
                stamp(end)
              }
            } else {
              // `1. `
              step()
              if (state.sliceDoc(n.to, n.to + 1) === ' ') decos.push(numberMark.range(n.from, n.to + 1))
            }
            return
          }
          case 'FencedCode':
          case 'CodeBlock': {
            // A box, as in a post; its fences only with the cursor in it.
            const [first, last] = [state.doc.lineAt(n.from).number, state.doc.lineAt(n.to).number]
            let inside = false
            for (const a of active) if (a >= first && a <= last) inside = true
            const fences = inside ? [] : n.node.getChildren('CodeMark').map((m) => state.doc.lineAt(m.from).number)
            for (let i = first; i <= last; i++) {
              const line = state.doc.line(i)
              decos.push(codeLine.range(line.from))
              if (i === first) decos.push(codeStart.range(line.from))
              if (i === last) decos.push(codeEnd.range(line.from))
              if (!fences.includes(i)) continue
              decos.push(fenceLine.range(line.from))
              if (line.to > line.from) decos.push(hide.range(line.from, line.to))
            }
            return
          }
          case 'HorizontalRule':
            if (shown(n.from)) return
            decos.push(ruleLine.range(state.doc.lineAt(n.from).from), hide.range(n.from, n.to))
            return
          case 'Paragraph': {
            // An item's further lines, written with spaces: under its text.
            if (n.node.parent?.name !== 'ListItem') return
            let depth = 0
            for (let p = n.node.parent.parent; p; p = p.parent) if (p.name === 'ListItem') depth++
            const own = state.doc.lineAt(n.node.parent.from).number
            for (let i = Math.max(state.doc.lineAt(n.from).number, own + 1); i <= state.doc.lineAt(n.to).number; i++) {
              const line = state.doc.line(i)
              const lead = /^[ \t]+(?=\S)/.exec(line.text)?.[0].length
              if (lead) decos.push(itemLine(depth + 1).range(line.from), indent(depth + 1).range(line.from, line.from + lead))
            }
            return
          }
          case 'HeaderMark': {
            // `## Title`: the hashes and the space after them. (Not the underline of a setext heading.)
            if (shown(n.from) || /^[=-]/.test(state.sliceDoc(n.from, n.from + 1))) return
            const end = state.sliceDoc(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to
            if (end > n.from) decos.push(hide.range(n.from, end))
            return
          }
          case 'QuoteMark': {
            // `> `: a bar along the quote (each of its lines); the mark itself hidden off the cursor's line.
            const line = state.doc.lineAt(n.from)
            if (n.from === line.from + (line.text.length - line.text.trimStart().length)) {
              const source = quotedFrom(line.number)
              decos.push((source ? Decoration.line({ class: 'cm-quote-line', attributes: { 'data-quote-from': source } }) : quoteLine).range(line.from))
            }
            if (!shown(n.from)) decos.push(hide.range(n.from, state.sliceDoc(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to))
            return
          }
          case 'Escape':
            // `\|`: the character, without its backslash.
            if (!shown(n.from)) decos.push(hide.range(n.from, n.from + 1))
            return
          case 'EmphasisMark':
          case 'StrikethroughMark':
          case 'HighlightMark':
            if (!shown(n.from)) decos.push(hide.range(n.from, n.to))
            return
          case 'Footnote':
          case 'InlineFootnote': {
            // [^1]: its number. ^[words]: its number, and the words after it, small.
            const num = footnotesOf(state).at.get(n.from)
            if (num === undefined) return
            const inline = n.name === 'InlineFootnote'
            if (inline) decos.push(footnoteText.range(n.from, n.to))
            if (shown(n.from)) return
            const r = Decoration.replace({ widget: new FootnoteNumber(num, inline ? 'inline' : 'ref') }).range(n.from, inline ? n.from + 2 : n.to)
            decos.push(r)
            atomic.push(r)
            if (inline) decos.push(hide.range(n.to - 1, n.to))
            return
          }
          case 'FootnoteWords': {
            const num = footnotesOf(state).at.get(n.from)
            for (let i = state.doc.lineAt(n.from).number; i <= state.doc.lineAt(n.to).number; i++) decos.push(footnoteLine.range(state.doc.line(i).from))
            if (num === undefined || shown(n.from)) return
            const mark = FOOTNOTE_WORDS.exec(state.sliceDoc(n.from, Math.min(n.to, n.from + 210)))
            if (!mark) return
            const r = Decoration.replace({ widget: new FootnoteNumber(num, 'words') }).range(n.from, n.from + mark[0].trimEnd().length)
            decos.push(r)
            atomic.push(r)
            return
          }
          case 'CodeMark':
            if (n.node.parent?.name === 'InlineCode' && !shown(n.from)) decos.push(hide.range(n.from, n.to))
            return
          case 'URL': {
            // An address on its own, as in posts; not a picture's or a [name]: url line's.
            const href = state.sliceDoc(n.from, n.to)
            if (/^https?:\/\//i.test(href) && !/^(Image|Link|LinkReference)$/.test(n.node.parent?.name ?? ''))
              decos.push(mdLink(href).range(n.from, n.to))
            return
          }
          case 'Link': {
            // [name](url): the name, as a link; the rest hidden off the cursor's line.
            const marks = n.node.getChildren('LinkMark')
            const url = n.node.getChild('URL')
            if (marks.length < 4 || !url) return false
            const [open, close] = marks
            if (close.from > open.to)
              decos.push(mdLink(state.sliceDoc(url.from, url.to), shown(n.from)).range(open.to, close.from))
            if (!shown(n.from)) {
              decos.push(hide.range(open.from, open.to))
              decos.push(hide.range(close.from, n.to))
              for (const e of n.node.getChildren('Escape')) if (e.to <= close.from) decos.push(hide.range(e.from, e.from + 1))
            }
            return false
          }
        }
      },
    })

    // [[Links]] aren't markdown: found by their text, but not in code.
    const text = state.sliceDoc(from, to)
    for (const m of text.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
      const start = from + m.index
      const end = start + m[0].length
      if (inCode(state, start)) continue
      const { note } = parseLink(m[1])
      const exists = !note || !!resolveNote(note, notes)
      const bar = m[1].indexOf('|')
      // With a name ([[target|name]]) only the name is shown.
      const nameFrom = bar < 0 ? start + 2 : start + 2 + bar + 1
      const link = Decoration.mark({ class: exists ? 'cm-wikilink' : 'cm-wikilink cm-wikilink-missing', attributes: { 'data-target': m[1], ...((shown(start) || unmarked(m[1])) && { 'data-unmarked': '' }) } })
      if (shown(start)) {
        decos.push(wikiMark.range(start, start + 2), link.range(start + 2, end - 2), wikiMark.range(end - 2, end))
      } else {
        decos.push(hide.range(start, nameFrom), link.range(nameFrom, end - 2), hide.range(end - 2, end))
      }
    }
    // #tags: a pill (lib/tags.ts has the rule). Not in code, nor inside [[links]] or (urls).
    const plain = text.replace(/!?\[\[[^\]\n]*\]\]|\]\([^)\n]*\)/g, (s) => ' '.repeat(s.length))
    for (const m of plain.matchAll(INLINE_TAG)) {
      const tag = cleanTag(m[2])
      if (!tag) continue
      const start = from + m.index + m[1].length
      if (inCode(state, start)) continue
      decos.push(Decoration.mark({ class: 'cm-tag', attributes: { 'data-tag': tag } }).range(start, start + 1 + tag.length))
    }
    // ~channels and /folders (lib/place-links.ts has the rule).
    for (const { name, at, place } of placesIn(text, find)) {
      const start = from + at
      if (inCode(state, start)) continue
      const end = start + written(name).length
      // Off the cursor's line it shows what it is: ~football for its folder's path, /projects for a ~projects from before.
      const real = placeName(place, name)
      if (real !== name && !shown(start)) decos.push(Decoration.replace({ widget: new PlaceName(real) }).range(start, end))
      else decos.push(Decoration.mark({ class: 'cm-place', attributes: { 'data-place': name } }).range(start, end))
    }
    // A block id at a line's end (` ^k3f9a`, lib/blocks.ts): hidden, dimmed on the cursor's line.
    for (const m of text.matchAll(/[ \t]\^[A-Za-z0-9-]+[ \t]*$/gm)) {
      const start = from + m.index
      if (inCode(state, start)) continue
      decos.push((shown(start) ? blockIdMark : hide).range(start, start + m[0].length))
    }
  }
  return { decorations: Decoration.set(decos, true), atomic: Decoration.set(atomic, true) }
}

function inCode(state: EditorState, pos: number) {
  for (let n: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent as typeof n)
    if (/Code/.test(n.name)) return true
  return false
}

/** `- [ ]` ⇄ `- [x]` (one in progress is ticked, a cancelled one opens again) for the checkbox at `pos` (the start of its drawn range), with ✅ the day it was ticked. */
export function toggleTask(view: EditorView, pos: number) {
  if (view.state.readOnly) return
  const line = view.state.doc.lineAt(pos)
  const m = /\[([ xX/-])\]|\(( |x|X)\)/.exec(line.text.slice(pos - line.from))
  if (!m) return
  const at = pos + m.index + 1
  // A checklist's box: no ✅ date, it isn't a to-do.
  const list = m[0].startsWith('(')
  const ticking = list ? m[2] === ' ' : !isClosed(statusOf(m[1]))
  const rest = view.state.sliceDoc(at + 2, line.to)
  const words = rest.trimStart()
  const changes = [{ from: at, to: at + 1, insert: ticking ? 'x' : ' ' }]
  if (words && !list) {
    const dated = markDoneOn(words, ticking ? ymd(new Date()) : null)
    if (dated !== words) changes.push({ from: line.to - words.length, to: line.to, insert: dated })
  }
  // A repeating one: its next goes above it, and unticking takes that back (server/todos.server.ts).
  const day = ticking ? ymd(new Date()) : parseTodo(words).doneOn
  const next = !list && day ? nextTodo(words, day) : null
  if (next !== null) {
    const added = view.state.sliceDoc(line.from, at - 1) + '[ ]' + view.state.sliceDoc(at + 2, line.to - words.length) + next
    const above = line.number > 1 ? view.state.doc.line(line.number - 1) : null
    if (ticking) changes.unshift({ from: line.from, to: line.from, insert: added + '\n' })
    else if (above?.text === added) changes.unshift({ from: above.from, to: line.from, insert: '' })
  }
  view.dispatch({ changes, userEvent: 'input.toggle' })
  // A moment to see it ticked, then it joins the done ones at the end of its list.
  if (ticking) {
    const number = line.number + (next === null ? 0 : 1)
    const text = view.state.doc.line(number).text
    setTimeout(() => moveDone(view, number, text), 600)
  }
}

/** Moves the ticked line (found again by its text, near where it was) to the end of its list. */
function moveDone(view: EditorView, near: number, text: string) {
  const { doc } = view.state
  const lines = doc.toString().split('\n')
  let i = -1
  for (let d = 0; d < lines.length && i < 0; d++)
    for (const k of [near - 1 - d, near - 1 + d])
      if (lines[k] === text) {
        i = k
        break
      }
  if (i < 0) return
  const to = doneTarget(lines, i)
  if (to === null) return
  const line = doc.line(i + 1)
  view.dispatch({
    changes: [
      { from: line.from, to: line.to + 1 },
      { from: doc.line(to + 1).to, insert: '\n' + text },
    ],
    userEvent: 'move.line',
  })
}

/** `title`: the name shown over the note. */
export function livePreview(notes: NoteRef[], find: FindPlace, onEditTodo?: (view: EditorView, pos: number) => void, title?: string) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      atomic: DecorationSet
      constructor(view: EditorView) {
        ;({ decorations: this.decorations, atomic: this.atomic } = build(view, notes, find, title))
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state))
          ({ decorations: this.decorations, atomic: this.atomic } = build(u.view, notes, find, title))
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.atomic ?? Decoration.none),
    },
  )
  return [
    plugin,
    lineFolds,
    EditorView.domEventHandlers({
      // Ticking a checkbox doesn't move the cursor or bring up the keyboard.
      mousedown: (e, view) => {
        const chip = (e.target as HTMLElement).closest<HTMLElement>('.cm-todo-chip, .cm-todo-edit')
        if (chip && onEditTodo) {
          e.preventDefault()
          onEditTodo(view, view.posAtDOM(chip))
          return true
        }
        const box = (e.target as HTMLElement).closest<HTMLElement>('.cm-task')
        if (!box) return false
        e.preventDefault()
        toggleTask(view, view.posAtDOM(box))
        return true
      },
    }),
  ]
}
