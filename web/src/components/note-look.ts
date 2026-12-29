// How a note's text is drawn, all of it: the one list of what draws in it, for the editor (NoteEditor.tsx) and for the
// server, which sends the text drawn before the editor is here (server/note-html.server.ts). Something new to draw goes in
// here, and its look in styles.css (A note's text as the editor draws it), never in one of the two: tests/note-html.test.tsx.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting } from '@codemirror/language'
import type { EditorState, Extension, TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { embedCards, setEmbeds } from '#/components/embeds'
import { frontmatter, frontmatterEnd } from '#/components/frontmatter'
import { markdownLook } from '#/components/markdown-look'
import { quoteFolds } from '#/components/quote-folds'
import { sectionFolds } from '#/components/section-folds'

/** `live`: livePreview (live-preview.ts), which the editor makes again when the notes change. `press`: what a press on a link or a quote does, before the folds' own. */
export const noteLook = ({ live, press = [], shortQuotes }: { live: Extension; press?: Extension; shortQuotes?: boolean }): Extension => [
  frontmatter,
  markdown({ base: markdownLanguage }),
  syntaxHighlighting(markdownLook),
  EditorView.lineWrapping,
  live,
  embedCards,
  sectionFolds,
  press,
  shortQuotes ? quoteFolds : [],
]

/** How a note opens: its cards drawn, and the cursor under the frontmatter, not in it (which would show its lines). */
export function opened(state: EditorState, cards: Map<string, string>): TransactionSpec {
  const end = frontmatterEnd(state.doc)
  return {
    effects: cards.size ? setEmbeds.of(cards) : [],
    selection: end ? { anchor: Math.min(end + 1, state.doc.length) } : undefined,
  }
}
