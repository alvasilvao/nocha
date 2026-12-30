// ==Highlights==, %%comments%% and footnotes[^1] for the editor's markdown, which has only GitHub's (lib/marks.ts has the rule).
// Their looks: markdown-look.ts and styles.css; the = hide off the cursor's line (live-preview.ts), a comment's % stay.
import type { BlockContext, MarkdownExtension } from '@lezer/markdown'
import { Tag, styleTags, tags } from '@lezer/highlight'
import { FOOTNOTE, FOOTNOTE_WORDS, INLINE_FOOTNOTE, footnoteGoesOn } from '#/lib/footnotes'
import { COMMENT, COMMENT_ENDS, COMMENT_OPENS } from '#/lib/marks'

export const highlightTag = Tag.define()
export const commentTag = Tag.define()

const [EQUALS, PERCENT, OPEN, CARET] = [61, 37, 91, 94]
const Highlight = { resolve: 'Highlight', mark: 'HighlightMark' }

/** How many quotes and lists a line is in, and their marks on it, as the parser's own code blocks ask it (not in its types). */
type Inside = { depth: number; baseIndent: number; indent: number; markers: ReturnType<BlockContext['elt']>[] }
const inside = (line: unknown) => line as Inside

export const noteMarks: MarkdownExtension = {
  defineNodes: ['Highlight', 'HighlightMark', 'NoteComment', { name: 'NoteCommentBlock', block: true }, 'Footnote', 'InlineFootnote', { name: 'FootnoteWords', block: true }],
  props: [styleTags({ 'Highlight/...': highlightTag, HighlightMark: tags.processingInstruction, NoteComment: commentTag, NoteCommentBlock: commentTag })],
  parseInline: [
    {
      name: 'Footnote',
      before: 'Link',
      parse(cx, next, pos) {
        if (next === OPEN && cx.char(pos + 1) === CARET) {
          const m = FOOTNOTE.exec(cx.slice(pos, Math.min(cx.end, pos + 204)))
          return m ? cx.addElement(cx.elt('Footnote', pos, pos + m[0].length)) : -1
        }
        if (next !== CARET || cx.char(pos + 1) !== OPEN) return -1
        const m = INLINE_FOOTNOTE.exec(cx.slice(pos, cx.end))
        return m ? cx.addElement(cx.elt('InlineFootnote', pos, pos + m[0].length, cx.parser.parseInline(m[1], pos + 2))) : -1
      },
    },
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
      name: 'FootnoteWords',
      before: 'FencedCode',
      parse(cx, line) {
        const m = inside(line).indent < inside(line).baseIndent + 4 ? FOOTNOTE_WORDS.exec(line.text.slice(line.pos)) : null
        if (!m) return false
        const from = cx.lineStart + line.pos
        let to = cx.lineStart + line.text.length
        const inner = cx.parser.parseInline(line.text.slice(line.pos + m[0].length), from + m[0].length)
        let blank = false
        while (cx.nextLine() && inside(line).depth >= cx.depth) {
          inner.push(...inside(line).markers)
          const text = line.text.slice(line.pos)
          if (!text.trim()) blank = true
          else if (footnoteGoesOn(' '.repeat(Math.max(0, inside(line).indent - inside(line).baseIndent)) + text, blank)) {
            blank = false
            to = cx.lineStart + line.text.length
            inner.push(...cx.parser.parseInline(text, cx.lineStart + line.pos))
          } else break
        }
        cx.addElement(cx.elt('FootnoteWords', from, to, inner.filter((e) => e.from < to)))
        return true
      },
      endLeaf: (_cx, line) => FOOTNOTE_WORDS.test(line.text.slice(line.pos)),
    },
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
