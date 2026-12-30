// The note editor loads only when a note is shown (lib/note-editor.ts): one import of it, or of CodeMirror,
// from anything else puts its 150 KB back in every page.
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

const SRC = path.join(import.meta.dirname, '../src')
/** `note-html.server.ts` draws a note as they do, on the server: nothing of it is in the page. */
const EDITOR = ['server/note-html.server.ts', 'components/NoteEditor.tsx', 'components/EditorBar.tsx', 'components/editor-actions.ts', 'components/template-menu.ts', 'components/footnotes.ts', 'components/embeds.ts', 'components/link-press.ts', 'components/live-preview.ts', 'components/markdown-look.ts', 'components/note-marks.ts', 'components/note-look.ts', 'components/frontmatter.ts', 'components/section-folds.ts', 'components/quote-folds.ts', 'components/suggest-menu.tsx']

it('only the editor’s own files import it, or CodeMirror (types aside)', () => {
  const found = (fs.readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !EDITOR.includes(f))
    .filter((f) =>
      /^import (?!type\b)[^;]*?from ['"](@codemirror\/|@lezer\/|#\/components\/(NoteEditor|EditorBar|editor-actions|template-menu|footnotes|embeds|link-press|live-preview|markdown-look|note-marks|note-look|frontmatter|section-folds|quote-folds|suggest-menu)['"])/m.test(
        fs.readFileSync(path.join(SRC, f), 'utf8').replace(/^import type .*$/gm, ''),
      ),
    )
  expect(found).toEqual([])
})

it('what draws in a note is listed once: neither the editor nor the server adds to it', () => {
  for (const f of ['components/NoteEditor.tsx', 'server/note-html.server.ts']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8')
    expect(text).toContain('noteLook({')
    // Importing one of these would be the start of a second list.
    const imported = [...text.matchAll(/^import (?!type\b)\{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim()))
    expect(imported.filter((n) => /^(markdown|syntaxHighlighting|HighlightStyle|markdownLook|embedCards|sectionFolds|quoteFolds|frontmatter|ensureSyntaxTree)$/.test(n)), f).toEqual([])
  }
})
