// Obsidian's own marks: ==highlighted== and %%a comment%% (in a line or a paragraph; or lines between two %% each alone on its
// line). The one rule for what is one: the editor (components/note-marks.ts), rendered text (server/markdown.server.ts), lists.
// A comment is always shown, only quieter: jobs and agents write in the notes too, and one nobody sees could say anything.
import { withoutFootnotes } from '#/lib/footnotes'

/** At the start of a text: its words are [1]. */
export const HIGHLIGHT = /^==(?![\s=])((?:(?!==)[^\n]|\n(?!\s*\n))*?[^\s=])==(?!=)/
export const COMMENT = /^%%(?:(?!%%)[\s\S])*%%/
/** A comment's first line, when more follow, and its last. */
export const COMMENT_OPENS = /^ {0,3}%%[ \t]*$/
export const COMMENT_ENDS = /%%[ \t]*$/

/** A line without the = of what's highlighted in it, or the marks of its footnotes. */
export const withoutMarks = (line: string) => withoutFootnotes(line).replace(/(?<!=)==(?![\s=])([^\n]{0,2000}?[^\s=])==(?!=)/g, '$1')
/** A text without its comments. */
export const withoutComments = (text: string) => (text.includes('%%') ? text.replace(/^ {0,3}%%[ \t]*\n[\s\S]*?%%[ \t]*$|%%(?:(?!%%|\n\s*\n)[\s\S])*%%/gm, '') : text)
