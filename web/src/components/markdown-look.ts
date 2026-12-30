// What markdown's own marks look like in the note editor, by class (.cm-md-… in styles.css): the server draws with them too.
import { HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { commentTag, highlightTag } from '#/components/note-marks'

export const markdownLook = HighlightStyle.define([
  // Their sizes and room are the line's (.cm-h1… in styles.css), the same as in a post.
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], class: 'cm-md-heading' },
  { tag: t.strong, class: 'cm-md-strong' },
  { tag: t.emphasis, class: 'cm-md-em' },
  { tag: t.strikethrough, class: 'cm-md-strike' },
  { tag: highlightTag, class: 'cm-md-highlight' },
  { tag: commentTag, class: 'cm-md-comment' },
  { tag: t.monospace, class: 'cm-md-code' },
  { tag: [t.link, t.url], class: 'cm-md-link' },
  { tag: t.quote, class: 'cm-md-quote' },
  // The marks themselves: #, **, -, >, ``` ...
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], class: 'cm-md-mark' },
])
