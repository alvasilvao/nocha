// The note editor: CodeMirror on the note's markdown, styled so it reads like the note (big
// headings, bold, round checkboxes, marks hidden off the cursor's line: live-preview.ts) while
// staying the exact text of the file. [[Links]] and #tags are clickable; typing [[ suggests note names,
// and # and a letter the tags in use.
import { written } from '#/lib/place-links'
import type { CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useRouter } from '@tanstack/react-router'
import { forwardRef, useEffect, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react'
import { toast } from 'sonner'
import { frontmatter, frontmatterEnd } from '#/components/frontmatter'
import { enterCheck, reopenOnDelete, slashCompletion } from '#/components/editor-actions'
import { EditorBar } from '#/components/EditorBar'
import { suggestMenu } from '#/components/suggest-menu'
import { openNochaLink } from '#/hooks/use-open-note'
import { openPlace } from '#/hooks/use-places'
import type { PlacesHere } from '#/hooks/use-places'
import { useTouch } from '#/hooks/use-touch'
import { linkPress, quotePressed } from '#/components/link-press'
import { livePreview, toggleTask } from '#/components/live-preview'
import { deletedToast } from '#/components/todo-changes'
import { TodoSheet } from '#/components/TodoEditor'
import { formatTodo, parseTodo } from '#/lib/todo-fields'
import type { TodoFields } from '#/lib/todo-fields'
import { parseLink, resolveNote } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { tagKey, tagPath } from '#/lib/tags'
import { blockIdOf, findRefLine, lineEmbed, newBlockId } from '#/lib/blocks'
import { cardKeys, embedCards, setEmbeds } from '#/components/embeds'
import { loadCards } from '#/lib/note-cards'
import { cardMarkdown } from '#/lib/drawn-blocks'
import { onReachable } from '#/lib/offline'
import { editorViews } from '#/lib/note-editor'
import { filesOf, uploadFiles } from '#/lib/upload'
import { pastedLink } from '#/lib/paste-link'
import { titleEdit } from '#/lib/link-title'
import { isFolded, outsideFolds, sectionFolds } from '#/components/section-folds'
import { inFoldedQuote, quoteFolds } from '#/components/quote-folds'
import { textChanges } from '#/lib/merge3'
import { textEnd } from '#/lib/tidy-todos'

type TagCount = { tag: string; count: number }

export type NoteEditorHandle = {
  /** Replaces the text without counting as an edit (e.g. the file changed elsewhere). */
  setText: (text: string) => void
  focus: () => void
  /** Dictation: remembers where its text goes (the cursor, or the end if the note wasn't touched yet). */
  markInsert: () => void
  /** Puts dictated text at the mark (kept in place through edits made meanwhile), as a normal edit. */
  insertAtMark: (text: string) => void
  clearMark: () => void
  /** Live dictation: what's been heard so far, shown in grey at the mark (not part of the text). */
  setPartial: (text: string) => void
  /**
   * What to put after `#` to link to or quote the cursor's line: its heading, or its block id (`^k3f9a`),
   * written into the line now if it has none (lib/blocks.ts). Null on an empty line, a quote or code.
   * The note editor's only (not the textarea standing in for it).
   */
  blockRef?: () => string | null
  /** Uploads pictures or files and puts their `![[…]]` at the cursor (the 📎). The note editor's only. */
  addFiles?: (files: File[]) => void
  /** Goes to a line (counted from 0), highlighted for a moment. The note editor's only. */
  showLine?: (line: number) => void
  /** Takes out the line whose card (![[photo.png]]) this element is in; what puts it back, or null if it isn't there. The note editor's only. */
  removeCard?: (el: Element) => (() => void) | null
}

/** Scrolls to a line (counted from 0) and highlights it for a moment. Returns what stops it, before the editor goes. */
function flashAt(v: EditorView, line: number, y: 'center' | 'start') {
  const { from, to } = v.state.doc.line(line + 1)
  // At the top: clear of the page's header.
  const scroll = () => EditorView.scrollIntoView(from, { y, yMargin: y === 'start' ? 90 : 5 })
  v.dispatch({ selection: isFolded(v.state, from) ? { anchor: from } : inFoldedQuote(v.state, to) ? { anchor: to } : undefined, effects: [setFlash.of(from), scroll()] })
  const again = setTimeout(() => v.dispatch({ effects: scroll() }), 250)
  const off = setTimeout(() => v.dispatch({ effects: setFlash.of(null) }), 2400)
  return () => {
    clearTimeout(again)
    clearTimeout(off)
  }
}

// A line a link pointed at (a quote's [[Note#^k3f9a]]), highlighted for a moment: its start, or null.
const setFlash = StateEffect.define<number | null>()
const flashLine = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects)
      if (e.is(setFlash)) deco = e.value === null ? Decoration.none : Decoration.set([Decoration.line({ class: 'cm-flash' }).range(e.value)])
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** Marks a change that came from the file, not from typing. */
const external = Annotation.define<boolean>()

// Where dictated text will go: a position that moves with edits made while recording, shown as a
// pulsing dot on a line of its own (dictation always starts a new line), followed in grey by what live
// dictation has heard so far. Not part of the text, so
// autosave never sees it.
const setMark = StateEffect.define<number | null>()
const setPartial = StateEffect.define<string>()
type Mark = { pos: number; partial: string }
class MarkWidget extends WidgetType {
  constructor(
    readonly partial: string,
    readonly newline: boolean,
  ) {
    super()
  }
  eq(other: MarkWidget) {
    return other.partial === this.partial && other.newline === this.newline
  }
  toDOM() {
    const wrap = document.createElement('span')
    if (this.newline) wrap.append(document.createElement('br'))
    const dot = document.createElement('span')
    dot.className = 'cm-voice-mark'
    wrap.append(dot)
    wrap.setAttribute('aria-label', 'Dictation goes here')
    if (this.partial) {
      const t = document.createElement('span')
      t.className = 'cm-voice-partial'
      t.textContent = this.partial
      wrap.append(t)
    }
    return wrap
  }
}
const voiceMark = StateField.define<Mark | null>({
  create: () => null,
  update(mark, tr) {
    for (const e of tr.effects) {
      if (e.is(setMark)) mark = e.value === null ? null : { pos: e.value, partial: '' }
      else if (e.is(setPartial) && mark) mark = { ...mark, partial: e.value }
    }
    return mark === null || !tr.docChanged ? mark : { ...mark, pos: tr.changes.mapPos(mark.pos, -1) }
  },
  provide: (f) =>
    EditorView.decorations.compute([f, 'doc'], (state) => {
      const m = state.field(f)
      if (m === null) return Decoration.none
      const newline = m.pos > 0 && state.doc.sliceString(m.pos - 1, m.pos) !== '\n'
      return Decoration.set([Decoration.widget({ widget: new MarkWidget(m.partial, newline), side: 1 }).range(m.pos)])
    }),
})

const highlight = HighlightStyle.define([
  // Their sizes and room are the line's (.cm-h1… in styles.css), the same as in a post.
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.monospace, fontFamily: 'ui-monospace, monospace', fontSize: '0.9em', backgroundColor: 'var(--muted)', borderRadius: '4px' },
  { tag: [t.link, t.url], color: 'var(--primary)' },
  { tag: t.quote, color: 'var(--muted-foreground)', fontStyle: 'italic' },
  // The marks themselves: #, **, -, >, ``` ...
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: 'var(--muted-foreground)', fontWeight: '400' },
])

const theme = EditorView.theme({
  '&': { fontSize: 'var(--body-size)', color: 'var(--foreground)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.5', overflow: 'visible' },
  // minWidth: a wide table or code in a quote scrolls by itself, not the page.
  '.cm-content': { minWidth: '0', padding: '0 0 2rem', minHeight: '50dvh', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in oklch, var(--primary) 25%, transparent) !important',
  },
  '.cm-placeholder': { color: 'var(--muted-foreground)' },
  // Links look as in posts and saved articles: styles.css, under Links in a text.
  '.cm-wikilink-mark': { color: 'var(--muted-foreground)', opacity: '0.6' },
  // A quote (`> …`, live-preview.ts): a bar along it, as in posts.
  '.cm-line.cm-quote-line': { borderLeft: '3px solid color-mix(in oklch, var(--primary) 35%, transparent)', paddingLeft: '0.75em' },
  // A block id on the cursor's line (live-preview.ts; hidden on the others).
  '.cm-block-id': { color: 'var(--muted-foreground)', fontSize: '0.8em', opacity: '0.7' },
  // A quote of another note (embeds.ts): the card's look is the posts' (.md .embed in styles.css).
  // The editor keeps line breaks as they are (pre-wrap); the card is HTML, laid out as in a post.
  '.cm-embed': { padding: '1px 0', cursor: 'text', whiteSpace: 'normal' },
  '.cm-embed .embed': { margin: '0.25rem 0' },
  // A table or a callout: the blank lines around it are its room.
  '.cm-drawn': { whiteSpace: 'normal', wordBreak: 'normal', overflowWrap: 'break-word', cursor: 'text', display: 'flow-root' },
  '.cm-drawn > *': { marginBlock: '0 !important' },
  // The frontmatter (frontmatter.ts): quiet properties, or its own lines while the cursor is in it.
  '.cm-properties': {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '0 0 0.75rem',
    fontSize: '0.85em',
    whiteSpace: 'normal',
    cursor: 'text',
  },
  '.cm-property': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 6px' },
  '.cm-property .cm-mdlink': { minWidth: '0', overflowWrap: 'anywhere' },
  '.cm-property-key': { color: 'var(--muted-foreground)', minWidth: '6em' },
  '.cm-line.cm-frontmatter': { fontFamily: 'ui-monospace, monospace', fontSize: '0.85em', color: 'var(--muted-foreground)' },
  // Whatever markdown makes of those lines (a heading, a rule) is undone.
  '.cm-line.cm-frontmatter span': { font: 'inherit !important', color: 'inherit !important', textDecoration: 'none !important' },
  // Live preview (live-preview.ts): checkboxes as on the To-do page, bullets as dots.
  '.cm-task': {
    display: 'inline-grid',
    placeItems: 'center',
    textIndent: '0',
    boxSizing: 'border-box',
    width: '18px',
    height: '18px',
    marginRight: 'calc(var(--list-step) - 18px)',
    // From the top: ticked, its ✓ would move it down.
    verticalAlign: 'top',
    marginTop: 'calc((1.5 * var(--body-size) - 18px) / 2)',
    borderRadius: '9999px',
    border: '2px solid color-mix(in oklch, var(--muted-foreground) 50%, transparent)',
    fontSize: '11px',
    lineHeight: '1',
    cursor: 'pointer',
    transition: 'border-color 150ms, background-color 150ms',
  },
  '.cm-task:hover': { borderColor: 'var(--primary)' },
  '.cm-task-list': { borderRadius: '4px' },
  '.cm-task-checked': {
    borderColor: 'var(--primary)',
    backgroundColor: 'var(--primary)',
    color: 'var(--primary-foreground)',
  },
  // Dots, numbers and checkboxes take one step, so items line up and wrap under their text.
  '.cm-bullet': { display: 'inline-block', textIndent: '0', width: 'var(--list-step)', paddingLeft: '9px', boxSizing: 'border-box' },
  '.cm-number': { display: 'inline-block', textIndent: '0', minWidth: 'var(--list-step)', whiteSpace: 'pre', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '.cm-number, .cm-number span': { color: 'inherit' },
  '.cm-indent': { display: 'inline-block', textIndent: '0', width: 'calc(var(--steps) * var(--list-step))', whiteSpace: 'pre' },
  '.cm-line.cm-item-line': { paddingLeft: 'calc(var(--steps) * var(--list-step))', textIndent: 'calc(var(--steps) * -1 * var(--list-step))' },
  // A list right under a paragraph: the gap a blank line would give (live-preview.ts).
  '.cm-line.cm-list-start': { paddingTop: 'var(--text-gap)' },
  // A to-do's details as chips (live-preview.ts): .todo-chip in styles.css, as in rendered text.
  '.cm-todo-edit': {
    display: 'inline-block',
    textIndent: '0',
    marginLeft: '0.4em',
    padding: '0 0.35em',
    borderRadius: '6px',
    fontSize: '0.85em',
    opacity: '0.55',
    cursor: 'pointer',
    userSelect: 'none',
  },
  '.cm-todo-edit:hover': { opacity: '1', backgroundColor: 'var(--accent)' },
  // Folds a to-do section (section-folds.ts). Padding for a finger, given back so the line keeps its height.
  '.cm-fold': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4em',
    margin: '-10px 0 -10px 0.1em',
    padding: '10px 14px 10px 8px',
    verticalAlign: 'middle',
    fontSize: '13px',
    fontWeight: '500',
    lineHeight: '1',
    letterSpacing: '0',
    fontVariantNumeric: 'tabular-nums',
    color: 'var(--muted-foreground)',
    cursor: 'pointer',
    userSelect: 'none',
  },
  '.cm-fold:hover': { color: 'var(--foreground)' },
  '.cm-fold-arrow': {
    width: '7px',
    height: '7px',
    borderRight: '1.5px solid currentColor',
    borderBottom: '1.5px solid currentColor',
    transform: 'translateY(-2px) rotate(45deg)',
  },
  '.cm-fold-closed .cm-fold-arrow': { transform: 'rotate(-45deg)' },
  '.cm-voice-mark': {
    display: 'inline-block',
    width: '0.55em',
    height: '0.55em',
    margin: '0 0.15em',
    borderRadius: '9999px',
    backgroundColor: 'var(--destructive)',
    verticalAlign: 'middle',
    animation: 'cm-voice-pulse 1.2s ease-in-out infinite',
  },
  '.cm-voice-partial': { color: 'var(--muted-foreground)', fontStyle: 'italic' },
  '@keyframes cm-voice-pulse': { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.25' } },
  '.cm-tooltip': { border: '1px solid var(--border)', backgroundColor: 'var(--popover)', borderRadius: '8px', overflow: 'hidden' },
})

/** Typing [[ suggests notes by name; picking one writes 'Name]]'. Channels and folders too, which are written ~name and /path instead. */
function linkCompletion(getNotes: () => NoteRef[], getPlaces: () => PlacesHere) {
  return (ctx: CompletionContext) => {
    const m = ctx.matchBefore(/\[\[[^\]\n|#]*$/)
    if (!m) return null
    const notes = getNotes()
    // A name shared by several notes needs its folder to be unambiguous.
    const count = new Map<string, number>()
    for (const n of notes) count.set(n.title.toLowerCase(), (count.get(n.title.toLowerCase()) ?? 0) + 1)
    const after = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2)
    return {
      from: m.from + 2,
      options: [...notes.map((n) => {
        const name = (count.get(n.title.toLowerCase()) ?? 0) > 1 ? n.id : n.title
        return {
          label: name,
          type: 'note',
          detail: n.folder || undefined,
          apply: after === ']]' ? name : name + ']]',
        }
      }), ...getPlaces().names.map((p) => ({
          ...placeOption(p),
          boost: -1,
          apply: (v: EditorView, _c: unknown, from: number, to: number) => {
            const end = v.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to
            const insert = `${written(p.name)} `
            v.dispatch({ changes: { from: from - 2, to: end, insert }, selection: { anchor: from - 2 + insert.length }, userEvent: 'input.complete' })
          },
        }))],
      validFor: /^[^\]\n|#]*$/,
      filter: true,
    }
  }
}

const placeOption = (p: PlacesHere['names'][number]) => ({ label: p.name, displayLabel: p.name.replace(/^\//, ''), type: p.channel ? 'channel' : 'folder', detail: p.channel ? 'Channel' : 'Folder' })

/** Typing ~ and a letter (at a line's start or after a space) suggests channels. */
function placeCompletion(getPlaces: () => PlacesHere) {
  return (ctx: CompletionContext) => {
    const m = ctx.matchBefore(/(?:^|[\s(])~[^\s~()[\]]*$/u)
    if (!m) return null
    const at = m.from + m.text.indexOf('~')
    // A bare ~ only on Ctrl-Space.
    if (at + 1 === ctx.pos && !ctx.explicit) return null
    for (let n: { name: string; parent: unknown } | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); n; n = n.parent as typeof n)
      if (/Code/.test(n.name)) return null
    const typed = ctx.state.sliceDoc(at + 1, ctx.pos).toLowerCase()
    return {
      from: at + 1,
      options: getPlaces().names.filter((p) => p.channel && p.name.toLowerCase() !== typed).map((p) => ({ ...placeOption(p), apply: p.name + ' ' })),
      validFor: /^[^\s~()[\]]*$/u,
      filter: true,
    }
  }
}

/**
 * Typing / and a letter suggests folders too, under the actions that fit (editor-actions.ts slashCompletion; a bare / lists
 * only those). Only ones with a part of the path starting so: Enter after "/etc" must stay a new line.
 */
function folderCompletion(getPlaces: () => PlacesHere) {
  return (ctx: CompletionContext) => {
    const m = ctx.matchBefore(/(?:^|[\s(])\/[\p{L}\p{N}_][^\s~()[\]]*$/u)
    if (!m || ctx.pos <= frontmatterEnd(ctx.state.doc)) return null
    for (let n: { name: string; parent: unknown } | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); n; n = n.parent as typeof n)
      if (/Code/.test(n.name)) return null
    const from = m.from + m.text.indexOf('/')
    const typed = ctx.state.sliceDoc(from, ctx.pos).toLowerCase()
    const options = getPlaces()
      .names.filter((p) => !p.channel && p.name !== typed && p.name.includes(typed))
      .map((p) => ({ ...placeOption(p), boost: -50, apply: p.name + ' ' }))
    return options.length ? { from, options } : null
  }
}

/** #later does something (server/later-tags.server.ts), so it's offered before it's ever used. */
const withLater = (tags: TagCount[]) => (tags.some((t) => tagKey(t.tag) === 'later') ? tags : [...tags, { tag: 'later', count: 0 }])

/** Typing # and a letter (at a line's start or after a space) suggests the tags already in use, and #later (Read later). */
function tagCompletion(getTags: () => TagCount[]) {
  return (ctx: CompletionContext) => {
    const m = ctx.matchBefore(/(?:^|[\s(])#[\p{L}\p{N}_/-]*$/u)
    if (!m) return null
    const hash = m.from + m.text.indexOf('#')
    // A bare # (a heading being typed) only on Ctrl-Space.
    if (hash + 1 === ctx.pos && !ctx.explicit) return null
    // Not in code.
    for (let n: { name: string; parent: unknown } | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); n; n = n.parent as typeof n)
      if (/Code/.test(n.name)) return null
    const typed = tagKey(ctx.state.sliceDoc(hash + 1, ctx.pos))
    return {
      from: hash + 1,
      // The tag typed so far isn't offered as itself.
      options: withLater(getTags())
        .filter((t) => tagKey(t.tag) !== typed)
        .map((t) => ({ label: t.tag, type: 'tag', detail: tagKey(t.tag) === 'later' ? 'Read later' : String(t.count), apply: t.tag + ' ' })),
      validFor: /^[\p{L}\p{N}_/-]*$/u,
      filter: true,
    }
  }
}

const NO_PLACES: PlacesHere = { find: () => null, names: [] }

/** A note longer than this isn't drawn whole. */
const WHOLE_CHARS = 20_000

/**
 * Draws and measures all of a short note at once, though it's off the screen. CodeMirror only guesses the height of
 * what isn't on it, so each day of the Journal grew or shrank (by hundreds of pixels) just as it was scrolled to. It
 * has this for printing only, inside: without it (another version), it guesses again.
 */
function drawWhole(v: EditorView) {
  if (v.state.doc.length > WHOLE_CHARS) return
  const inside = v as unknown as { viewState?: { printing?: boolean }; measure?: () => void }
  if (typeof inside.viewState?.printing !== 'boolean' || !inside.measure) return
  inside.viewState.printing = true
  inside.measure()
}

export const NoteEditor = forwardRef<
  NoteEditorHandle,
  {
    /** The text, asked for once the editor is made: it may have changed while the editor loaded. */
    initial: () => string
    notes: NoteRef[]
    /** The tags in use, for suggestions as # is typed. */
    tags?: TagCount[]
    /** Its tables, callouts and cards as they were when it was read, drawn. */
    drawn?: Record<string, string>
    /** The channels and folders a ~name can mean. */
    places?: PlacesHere
    /** Goes up when any note changes (the notes tree's): quotes of other notes are fetched again. */
    version?: number
    onChange: (text: string) => void
    onOpenLink: (target: string, click: MouseEvent) => void
    onEscape?: () => void
    autoFocus?: boolean
    /** A line to show, briefly highlighted: a heading's text, or ^ and a block id (lib/blocks.ts findRefLine). */
    reveal?: string
    /** Its to-dos are kept at the bottom (lib/tidy-todos.ts): writing goes on above them, not at the very end. */
    todosBelow?: boolean
    /** The name shown over it: a first `# Title` that says the same isn't shown again. */
    title?: string
    /** Long quotes show their start (components/quote-folds.ts). */
    shortQuotes?: boolean
    /** Only to read (a day in its thread: DayText.tsx): it looks the same, and nothing in it can be changed. */
    readOnly?: boolean
  }
>(function NoteEditor({ initial, notes, tags = [], drawn, places = NO_PLACES, version, onChange, onOpenLink, onEscape, autoFocus, reveal, todosBelow, title, shortQuotes, readOnly }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const links = useRef(new Compartment())
  // Whether the cursor was ever placed: until then, dictation goes at the end of the note.
  const touched = useRef(false)
  // Writing in it now: a phone shows the button bar.
  const [focused, setFocused] = useState(false)
  const touch = useTouch()
  /** Where writing goes on when the cursor was never placed. */
  const writeAt = (v: EditorView) => (latest.current.todosBelow ? textEnd(v.state.doc.toString()) : v.state.doc.length)
  // Latest props for callbacks created once with the editor.
  const router = useRouter()
  const latest = useRef({ notes, tags, places, onChange, onOpenLink, onEscape, router, todosBelow, editTodo: (_v: EditorView, _pos: number) => {} })
  // The to-do open in its editor (TodoSheet): its line as it was then, and where.
  const [editing, setEditing] = useState<{ pos: number; raw: string; fields: TodoFields; done: boolean } | null>(null)
  const editTodo = (v: EditorView, pos: number) => {
    if (v.state.readOnly) return
    const line = v.state.doc.lineAt(pos)
    const m = TODO_LINE.exec(line.text)
    if (!m) return
    setEditing({ pos: line.from, raw: line.text, fields: parseTodo(m[4]), done: m[2] !== ' ' })
  }
  /** The open to-do's line now (found again by its text if lines moved), or null if it changed. */
  const editingLine = () => {
    const v = view.current
    if (!v || !editing) return null
    const { doc } = v.state
    const at = editing.pos <= doc.length ? doc.lineAt(editing.pos) : null
    if (at && at.text === editing.raw) return at
    for (let n = 1; n <= doc.lines; n++) if (doc.line(n).text === editing.raw) return doc.line(n)
    toast.error('That to-do changed meanwhile')
    return null
  }
  latest.current = { notes, tags, places, onChange, onOpenLink, onEscape, router, todosBelow, editTodo }
  // A quote's source (lib/quote.ts): a message, or a note that's there (a link to one that's gone would make it).
  const isMessage = (source: string) => /^\/(?:messages|m)\/\d/.test(source)
  const quoteOpens = (source: string) => isMessage(source) || !!resolveNote(parseLink(source).note, latest.current.notes)
  const undoToast = useRef<string | number>(undefined)
  useEffect(() => () => void (undoToast.current !== undefined && toast.dismiss(undoToast.current)), [])
  const todoHandlers = {
    onSave: async (f: TodoFields) => {
      const line = editingLine()
      const m = line && TODO_LINE.exec(line.text)
      if (!line || !m) return false
      view.current!.dispatch({ changes: { from: line.from, to: line.to, insert: `${m[1]}${m[2]}${m[3].trimEnd()} ${formatTodo(f)}` }, userEvent: 'input.todo' })
      return true
    },
    onToggleDone: () => {
      const line = editingLine()
      if (line) toggleTask(view.current!, line.from)
      setEditing(null)
    },
    onDelete: async () => {
      const line = editingLine()
      if (!line) return false
      const { doc } = view.current!.state
      // The line and its break (the one before it, for the last line).
      const from = line.to < doc.length ? line.from : Math.max(0, line.from - 1)
      const to = line.to < doc.length ? line.to + 1 : line.to
      const v = view.current!
      const { text, number } = line
      v.dispatch({ changes: { from, to }, userEvent: 'delete.todo' })
      // Its Undo writes in this editor, so it goes when the editor does.
      undoToast.current = deletedToast(() => {
        const last = number > v.state.doc.lines
        const at = last ? v.state.doc.length : v.state.doc.line(number).from
        v.dispatch({ changes: { from: at, insert: last ? `\n${text}` : `${text}\n` }, userEvent: 'input.todo' })
      })
      return true
    },
  }

  // Quotes' cards, tables and callouts (components/embeds.ts): fetched for those not drawn yet, or all again (force) when
  // a note changed. An answer from before that is old.
  const embedHtml = useRef(new Map<string, string>(Object.entries(drawn ?? {})))
  const embedAsk = useRef(0)
  const embedAsked = useRef(new Set<string>())
  const embedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const loadEmbeds = async (force = false) => {
    const v = view.current
    if (!v) return
    const wanted = force ? cardKeys(v.state) : cardKeys(v.state, true).filter((t) => !embedAsked.current.has(t))
    if (wanted.length === 0) return
    if (force) embedAsk.current++
    const ask = embedAsk.current
    for (const t of wanted) embedAsked.current.add(t)
    await loadCards(wanted, (got, copy) => {
      if (ask !== embedAsk.current || !view.current) return
      const next = new Map(embedHtml.current)
      // A kept copy is no newer than what's drawn.
      for (const [t, h] of Object.entries(got)) if (!copy || !next.has(t)) next.set(t, h)
      embedHtml.current = next
      view.current.dispatch({ effects: setEmbeds.of(next) })
    })
  }
  const loadEmbedsSoon = () => {
    clearTimeout(embedTimer.current)
    embedTimer.current = setTimeout(() => void loadEmbeds(), 400)
  }

  // Before the page is drawn: in place of the note's plain text, never an empty box first.
  useLayoutEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial(),
        extensions: [
          frontmatter,
          history(),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            // The suggestion list handles its own Esc first, so Esc closes suggestions before leaving.
            { key: 'Escape', run: () => (latest.current.onEscape ? (latest.current.onEscape(), true) : false) },
          ]),
          // Before markdown's own Enter (so listed before it); the suggestion list's still comes first.
          Prec.high(keymap.of([{ key: 'Enter', run: enterCheck }])),
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences', writingsuggestions: 'true', 'aria-label': 'Note text' }),
          readOnly
            ? [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorState.changeFilter.of((tr) => !!tr.annotation(external))]
            : placeholder('Start writing…'),
          theme,
          links.current.of(livePreview(latest.current.notes, latest.current.places.find, (v, pos) => latest.current.editTodo(v, pos), title)),
          suggestMenu([linkCompletion(() => latest.current.notes, () => latest.current.places), tagCompletion(() => latest.current.tags), placeCompletion(() => latest.current.places), slashCompletion, folderCompletion(() => latest.current.places)]),
          reopenOnDelete,
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(external)))
              latest.current.onChange(u.state.doc.toString())
          }),
          voiceMark,
          flashLine,
          embedCards,
          sectionFolds,
          // Before the folds, whose own press opens one out.
          linkPress(quoteOpens),
          shortQuotes ? quoteFolds : [],
          EditorView.updateListener.of((u) => {
            if (u.docChanged) loadEmbedsSoon()
            // Out of a table that was written in: drawn again at once.
            else if (u.selectionSet && cardKeys(u.state, true).some((t) => !embedAsked.current.has(t))) void loadEmbeds()
          }),
          EditorView.updateListener.of((u) => {
            if (u.focusChanged) setFocused(u.view.hasFocus)
          }),
          EditorView.domEventHandlers({
            focus: () => {
              touched.current = true
              return false
            },
            // A tap in the empty space under the note: on with the text, above the to-dos at the bottom.
            mousedown: (e, v) => {
              if (e.button !== 0 || e.shiftKey || !latest.current.todosBelow) return false
              const at = writeAt(v)
              const bottom = v.coordsAtPos(v.state.doc.length)?.bottom
              if (at === v.state.doc.length || bottom === undefined || e.clientY <= bottom) return false
              e.preventDefault()
              v.focus()
              v.dispatch({ selection: { anchor: at }, scrollIntoView: true })
              return true
            },
            // A picture or file pasted or dropped: into the vault's attachments, `![[name]]` where it went.
            paste: (e, v) => {
              const files = filesOf(e.clipboardData)
              if (!files.length) {
                // The editor pastes; a link gets its title after.
                void nameLink(v, e.clipboardData, v.state.selection.main.from)
                return false
              }
              e.preventDefault()
              void insertFiles(v, files, v.state.selection.main.head)
              return true
            },
            drop: (e, v) => {
              const files = filesOf(e.dataTransfer)
              if (!files.length || v.state.readOnly) return false
              e.preventDefault()
              const at = v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.selection.main.head
              void insertFiles(v, files, at)
              return true
            },
            click: (e) => {
              const el = (e.target as HTMLElement).closest<HTMLElement>('.cm-wikilink')
              if (el?.dataset.target) {
                e.preventDefault()
                latest.current.onOpenLink(el.dataset.target, e)
                return true
              }
              // A #tag: its notes, beside.
              const tag = (e.target as HTMLElement).closest<HTMLElement>('.cm-tag')?.dataset.tag
              if (tag) {
                e.preventDefault()
                void openNochaLink(latest.current.router, tagPath(tag), e)
                return true
              }
              // A ~channel or /folder.
              const place = (e.target as HTMLElement).closest<HTMLElement>('.cm-place')?.dataset.place
              const found = place && latest.current.places.find(place)
              if (found) {
                e.preventDefault()
                openPlace(latest.current.router, found)
                return true
              }
              // [name](url): a message (/messages/…), a note or a tag opens beside, another Nocha page in place, another site in a new tab.
              const href = (e.target as HTMLElement).closest<HTMLElement>('.cm-mdlink')?.dataset.href
              if (!href) {
                const source = e.shiftKey ? null : quotePressed(e.target as Element)
                if (!source || !quoteOpens(source)) return false
                e.preventDefault()
                if (isMessage(source)) void openNochaLink(latest.current.router, source, e)
                else latest.current.onOpenLink(source, e)
                return true
              }
              e.preventDefault()
              // Only Nocha paths (not //host or /\host, another site) and web or mail links: notes can hold
              // text from the web (jobs write them), and a javascript: link would run in Nocha.
              if (/^\/(?![/\\])/.test(href)) void openNochaLink(latest.current.router, href, e)
              else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
              return true
            },
          }),
        ],
      }),
    })
    view.current = v
    if (embedHtml.current.size) v.dispatch({ effects: setEmbeds.of(embedHtml.current) })
    // The cursor starts under the frontmatter, not in it (which would show its lines).
    const fm = frontmatterEnd(v.state.doc)
    if (fm) v.dispatch({ selection: { anchor: Math.min(fm + 1, v.state.doc.length) } })
    editorViews.set(v.dom, v)
    // Not if you're writing somewhere else by now (the title, a search): the editor may come a moment later.
    if (autoFocus && !document.activeElement?.closest('input, textarea, [contenteditable="true"]')) {
      touched.current = true
      v.focus()
      v.dispatch({ selection: { anchor: outsideFolds(v.state, writeAt(v)) } })
    }
    if (shortQuotes) drawWhole(v)
    // Cards that came with it are asked for again: it may be a copy kept on this device, and what they quote may have changed.
    void loadEmbeds(Object.keys(drawn ?? {}).some((key) => cardMarkdown(key) !== key))
    return () => {
      clearTimeout(embedTimer.current)
      v.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one editor per note (the page keys it by note)
  }, [])

  // Opened at a line (a link to it): there, in the middle of the screen, highlighted for a moment. Again
  // a little later, as the page's own scroll restoring can land after the first.
  useEffect(() => {
    const v = view.current
    if (!v || !reveal) return
    const i = findRefLine(v.state.doc.toString(), reveal)
    if (i < 0) return void toast('That line isn’t in the note any more', { icon: '❝' })
    return flashAt(v, i, 'center')
  }, [reveal])

  // Nocha answers again: its cards in place of the kept ones, and any there was no copy of.
  useEffect(() => onReachable(() => void loadEmbeds(true)), [])

  // A note changed somewhere: the quotes show it.
  const firstVersion = useRef(version)
  useEffect(() => {
    if (version === firstVersion.current) return
    firstVersion.current = version
    void loadEmbeds(true)
  }, [version])

  // New or removed notes change which links show as missing.
  useEffect(() => {
    view.current?.dispatch({ effects: links.current.reconfigure(livePreview(notes, places.find, (v, pos) => latest.current.editTodo(v, pos), title)) })
  }, [notes, places, title])

  const flashing = useRef<() => void>(undefined)
  useEffect(() => () => flashing.current?.(), [])

  useImperativeHandle(ref, () => ({
    showLine(line) {
      const v = view.current
      if (!v || line >= v.state.doc.lines) return
      flashing.current?.()
      flashing.current = flashAt(v, line, 'start')
    },
    removeCard(el) {
      const v = view.current
      if (!v || !v.contentDOM.contains(el)) return null
      const doc = v.state.doc
      const line = doc.lineAt(v.posAtDOM(el.closest('.cm-embed') ?? el))
      if (!lineEmbed(line.text)) return null
      // With its line break; the last line, with the one before.
      const from = line.number === doc.lines && line.from > 0 ? line.from - 1 : line.from
      const to = Math.min(line.to + 1, doc.length)
      const cut = doc.sliceString(from, to)
      v.dispatch({ changes: { from, to }, annotations: isolateHistory.of('full'), userEvent: 'delete.card' })
      return () => {
        const now = view.current
        if (!now) return
        // The text may have changed since: back at the same line, or the end.
        const d = now.state.doc
        const last = cut.startsWith('\n') || line.number > d.lines
        now.dispatch({ changes: last ? { from: d.length, insert: '\n' + line.text } : { from: d.line(line.number).from, insert: line.text + (cut.endsWith('\n') ? '\n' : '') }, userEvent: 'input.card' })
      }
    },
    addFiles(files) {
      const v = view.current
      if (v) void insertFiles(v, files, touched.current ? v.state.selection.main.head : writeAt(v))
    },
    setText(text) {
      const v = view.current
      if (!v || v.state.doc.toString() === text) return
      // Only the lines that differ, so the cursor stays where it was (a change merged in from elsewhere).
      v.dispatch({ changes: textChanges(v.state.doc.toString(), text), annotations: external.of(true) })
    },
    focus() {
      view.current?.focus()
    },
    markInsert() {
      const v = view.current
      if (!v) return
      v.dispatch({ effects: setMark.of(touched.current ? v.state.selection.main.head : writeAt(v)) })
    },
    insertAtMark(text) {
      const v = view.current
      if (!v || !text) return
      const doc = v.state.doc
      const pos = Math.min(v.state.field(voiceMark)?.pos ?? doc.length, doc.length)
      // Each dictation on a line of its own: a line break before it unless it's at the start of a
      // line, and after it if the line went on past the mark.
      const before = doc.sliceString(pos - 1, pos)
      const after = doc.sliceString(pos, pos + 1)
      const head = (before && before !== '\n' ? '\n' : '') + text.trim()
      const insert = head + (after && after !== '\n' ? '\n' : '')
      v.dispatch({
        changes: { from: pos, insert },
        selection: { anchor: pos + head.length },
        effects: [setMark.of(null), EditorView.scrollIntoView(pos + head.length, { y: 'nearest' })],
        userEvent: 'input.dictation',
      })
    },
    clearMark() {
      view.current?.dispatch({ effects: setMark.of(null) })
    },
    blockRef() {
      const v = view.current
      if (!v) return null
      const line = v.state.doc.lineAt(v.state.selection.main.head)
      const text = line.text
      if (!text.trim() || lineEmbed(text) || /^\s*(```|~~~)/.test(text) || /^\s*(-{3,}|\*{3,})\s*$/.test(text)) return null
      // In a code block: not a line of its own.
      for (let n: { name: string; parent: unknown } | null = syntaxTree(v.state).resolveInner(line.from, 1); n; n = n.parent as typeof n)
        if (/Code/.test(n.name)) return null
      const heading = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(text)
      if (heading && !blockIdOf(text)) return heading[1].replace(/[[\]|#^]/g, '').trim() || null
      const have = blockIdOf(text)
      if (have) return '^' + have
      const id = newBlockId(v.state.doc.toString())
      const end = line.from + text.trimEnd().length
      v.dispatch({ changes: { from: end, to: line.to, insert: ` ^${id}` }, userEvent: 'input.blockid' })
      return '^' + id
    },
    setPartial(text) {
      const v = view.current
      if (!v || !v.state.field(voiceMark)) return
      const mark = v.state.field(voiceMark)!
      v.dispatch({ effects: [setPartial.of(text), EditorView.scrollIntoView(mark.pos, { y: 'nearest' })] })
    },
  }))

  return (
    <>
      <div ref={host} />
      {touch && focused && <EditorBar view={() => view.current} />}
      {editing && (
        <TodoSheet open onClose={() => setEditing(null)} fields={editing.fields} done={editing.done} autoFocus={false} {...todoHandlers} />
      )}
    </>
  )
})

/** A to-do's line: its start up to `[`, the mark, `] `, and its words with their details. */
const TODO_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\](?:\s+|$))(.*)$/

/** A link pasted at `at`: its page's title in place of the bare address, once known. Undo brings the address back. */
async function nameLink(v: EditorView, data: DataTransfer | null, at: number) {
  const link = await pastedLink(data)
  if (!link || !v.dom.isConnected) return
  const edit = titleEdit(v.state.doc.toString(), link.url, link.title, at)
  if (!edit || edit.from < frontmatterEnd(v.state.doc)) return
  for (let n: { name: string; parent: unknown } | null = syntaxTree(v.state).resolveInner(edit.from, 1); n; n = n.parent as typeof n)
    if (/Code/.test(n.name)) return
  v.dispatch({ changes: edit, annotations: isolateHistory.of('full'), userEvent: 'input.linktitle' })
}

/** Uploads files and puts their `![[…]]` at `at`, each on a line of its own. */
async function insertFiles(v: EditorView, files: File[], at: number) {
  const text = await uploadFiles(files)
  if (!text || !v.dom.isConnected) return
  const pos = Math.min(at, v.state.doc.length)
  const line = v.state.doc.lineAt(pos)
  const before = pos > line.from ? '\n' : ''
  const after = pos < line.to ? '\n' : ''
  const insert = before + text + after
  v.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } })
  v.focus()
}
