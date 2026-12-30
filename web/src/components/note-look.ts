// How a note's text is drawn, all of it: the one list of what draws in it, for the editor (NoteEditor.tsx) and for the
// server, which sends the text drawn before the editor is here (server/note-html.server.ts). Something new to draw goes in
// here, and its look in styles.css (A note's text as the editor draws it), never in one of the two: tests/note-html.test.tsx.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, syntaxHighlighting } from '@codemirror/language'
import type { EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { embedCards, setEmbeds } from '#/components/embeds'
import { frontmatter, frontmatterEnd } from '#/components/frontmatter'
import { markdownLook } from '#/components/markdown-look'
import { noteMarks } from '#/components/note-marks'
import { quoteFolds } from '#/components/quote-folds'
import { sectionFolds } from '#/components/section-folds'

/** `live`: livePreview (live-preview.ts), which the editor makes again when the notes change. `press`: what a press on a link or a quote does, before the folds' own. */
export const noteLook = ({ live, press = [], shortQuotes }: { live: Extension; press?: Extension; shortQuotes?: boolean }): Extension => [
  frontmatter,
  markdown({ base: markdownLanguage, extensions: noteMarks }),
  syntaxHighlighting(markdownLook),
  EditorView.lineWrapping,
  live,
  embedCards,
  sectionFolds,
  press,
  shortQuotes ? quoteFolds : [],
]

/**
 * A note's state as it opens: all of it read (left to itself, CodeMirror reads for a moment, and what's after that is drawn
 * as markdown first, on a slow phone for half a second), its cards drawn, and the cursor under the frontmatter, not in it
 * (which would show its lines). `ms`: how long reading may take.
 */
export function opened(state: EditorState, cards: Map<string, string>, ms: number): EditorState {
  ensureSyntaxTree(state, state.doc.length, ms)
  const end = frontmatterEnd(state.doc)
  // The state after a change has what was read; this one still has what it started with.
  return state.update({
    effects: cards.size ? setEmbeds.of(cards) : [],
    selection: end ? { anchor: Math.min(end + 1, state.doc.length) } : undefined,
  }).state
}
