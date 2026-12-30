// ==Highlights== and %%comments%% for the editor's markdown, which has only GitHub's (lib/marks.ts has the rule).
// Their looks: markdown-look.ts and styles.css; the = hide off the cursor's line (live-preview.ts), a comment's % stay.
import type { BlockContext, MarkdownExtension } from '@lezer/markdown'
import { Tag, styleTags, tags } from '@lezer/highlight'
import { COMMENT, COMMENT_ENDS, COMMENT_OPENS } from '#/lib/marks'

export const highlightTag = Tag.define()
export const commentTag = Tag.define()

const [EQUALS, PERCENT] = [61, 37]
const Highlight = { resolve: 'Highlight', mark: 'HighlightMark' }

/** How many quotes and lists a line is in, and their marks on it, as the parser's own code blocks ask it (not in its types). */
type Inside = { depth: number; markers: ReturnType<BlockContext['elt']>[] }
const inside = (line: unknown) => line as Inside

export const noteMarks: MarkdownExtension = {
  defineNodes: ['Highlight', 'HighlightMark', 'NoteComment', { name: 'NoteCommentBlock', block: true }],
  props: [styleTags({ 'Highlight/...': highlightTag, HighlightMark: tags.processingInstruction, NoteComment: commentTag, NoteCommentBlock: commentTag })],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS || cx.char(pos - 1) === EQUALS) return -1
        const [before, after] = [cx.slice(pos - 1, pos), cx.slice(pos + 2, pos + 3)]
        return cx.addDelimiter(Highlight, pos, pos + 2, /\S/.test(after), /\S/.test(before))
      },
    },
    {
      name: 'NoteComment',
      parse(cx, next, pos) {
        if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1
        const m = COMMENT.exec(cx.slice(pos, cx.end))
        return m ? cx.addElement(cx.elt('NoteComment', pos, pos + m[0].length)) : -1
      },
    },
  ],
  parseBlock: [
    {
      name: 'NoteCommentBlock',
      before: 'FencedCode',
      parse(cx, line) {
        if (!COMMENT_OPENS.test(line.text.slice(line.pos))) return false
        const from = cx.lineStart + line.pos
        let to = cx.lineStart + line.text.length
        const marks: Inside['markers'] = []
        // One not ended yet goes to the end, as in Obsidian.
        while (cx.nextLine() && inside(line).depth >= cx.depth) {
          marks.push(...inside(line).markers)
          to = cx.lineStart + line.text.length
          if (!COMMENT_ENDS.test(line.text)) continue
          cx.nextLine()
          break
        }
        cx.addElement(cx.elt('NoteCommentBlock', from, to, marks))
        return true
      },
      endLeaf: (_cx, line) => COMMENT_OPENS.test(line.text.slice(line.pos)),
    },
  ],
}
