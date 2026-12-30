// Footnotes, as in Obsidian: `[^1]` or `[^name]` in the text, its `[^1]: words` anywhere, and `^[words]` right there. The one rule
// for what is one, for the editor (components/note-marks.ts) and rendered text (server/markdown.server.ts). They're numbered in
// the order the text names them, whatever they're called; one nothing names comes after, still shown.

/** At the start of a text: its name is [1]. `[^1](url)` is a link. */
export const FOOTNOTE = /^\[\^([^\]\s[]{1,200})\](?!\()/
/** At the start of a text: its words are [1], with links in them. */
export const INLINE_FOOTNOTE = /^\^\[((?:\[\[[^\]\n]{0,500}\]\]|\[[^[\]\n]{0,500}\]|\\.|[^[\]\\\n]){1,2000})\]/
/** The start of a footnote's words: its name is [1]. */
export const FOOTNOTE_WORDS = /^ {0,3}\[\^([^\]\s[]{1,200})\]:[ \t]*/

const OTHER_BLOCK = /^ {0,3}(?:#{1,6}\s|>|[-*+]\s|\d+[.)]\s|```|~~~|%%[ \t]*$|\[\^[^\]\s[]{1,200}\]:|(?:[-*_][ \t]*){3,}$)/
/** Whether a line with something in it goes on with the footnote above: further in, or right under it and nothing else. */
export const footnoteGoesOn = (line: string, afterBlank: boolean) => /^(?: {2}|\t)/.test(line) || (!afterBlank && !OTHER_BLOCK.test(line))

export const footnoteKey = (name: string) => name.toLowerCase()

/** A line without the marks of its footnotes: the words of one in the line stay, in brackets. */
export const withoutFootnotes = (line: string) =>
  line.includes('[^') || line.includes('^[')
    ? line
        .replace(FOOTNOTE_WORDS, '')
        .replace(/\[\^[^\]\s[]{1,200}\](?!\()/g, '')
        .replace(/[ \t]?\^\[((?:\[\[[^\]\n]{0,500}\]\]|\[[^[\]\n]{0,500}\]|[^[\]\n]){1,2000})\]/g, ' ($1)')
    : line
