// Markdown → HTML for messages. Raw HTML in the markdown is shown as text, and only
// http(s)/mailto links are kept (and links to a message in Nocha, /messages/48), because bots write text
// they found on the web.
import { Marked } from 'marked'
import type { Token, TokenizerAndRendererExtension, Tokens } from 'marked'
import { startOf } from './marked-starts.server'
import { embedSource, notesVersion, resolve } from './notes.server'
import { fileUrl, findFile, isImageName } from './attachments.server'
import { viaNocha } from './link-titles.server'
import { mayBeFile } from '#/lib/note-files'
import { linkLabel, noteHref, parseLink, unmarked } from '#/lib/note-links'
import { escapeHtml } from '#/lib/html'
import { hashOf } from './hash.server'
import { indexHeld } from './notes-index.server'
import { limited } from './time-limit.server'
import { FOOTNOTE, FOOTNOTE_WORDS, INLINE_FOOTNOTE, footnoteGoesOn, footnoteKey } from '#/lib/footnotes'
import { COMMENT, HIGHLIGHT, withoutComments, withoutMarks } from '#/lib/marks'
import { PLACE_START, placeAtStart, written } from '#/lib/place-links'
import type { Place } from '#/lib/place-links'
import { goesToPage, isNochaLink } from '#/lib/nocha-links'
import { placeHtml, places } from './places.server'
import { cleanTag, tagPath } from '#/lib/tags'
import { ymd } from '#/lib/dates'
import { isClosed, statusOf, todoChips } from '#/lib/todo-fields'

/**
 * [[Note]], [[Note|shown]], [[Note#Heading]] (and ![[embeds]] inside a line): a link to the note,
 * found as Obsidian does (notes.server.ts `resolve`). One to a note that isn't there yet is marked
 * missing; clicking it makes the note (hooks/use-open-note.ts, which catches clicks on a.wikilink).
 * Not inside code: code spans and blocks are lexed before this sees their text.
 */
export const wikilink: TokenizerAndRendererExtension = {
  name: 'wikilink',
  level: 'inline',
  start: startOf('wikilink', (src) => src.match(/!?\[\[/)?.index),
  tokenizer(src) {
    const m = /^!?\[\[([^\]\n]+?)\]\]/.exec(src)
    if (!m) return undefined
    const inner = m[1]
    const { note, heading } = parseLink(inner)
    if (!note && !heading) return undefined
    const shown = linkLabel(inner)
    return { type: 'wikilink', raw: m[0], note, heading, shown, bang: m[0].startsWith('!'), inner }
  },
  renderer(token) {
    const { note, heading, shown, bang, inner } = token as unknown as { note: string; heading?: string; shown: string; bang: boolean; inner: string }
    // ![[photo.png]] or [[report.pdf]]: a file kept in the vault (attachments.server.ts).
    if (isFileTarget(note)) return fileHtml(inner, bang)
    if (!note) return escapeHtml(shown) // [[#Heading]]: a heading in the same note
    return wikilinkHtml(note, shown, heading)
  },
}

/**
 * #tags (lib/tags.ts): a link to the tag's page (hooks/use-open-note.ts opens it in place). Only at
 * the start of the text or after a space or `(`, as `start` finds them; not in a link's text.
 */
const TAG_START = /(^|[\s(])#[\p{L}\p{N}_/-]*[\p{L}_/-]/u
export const hashtag: TokenizerAndRendererExtension = {
  name: 'hashtag',
  level: 'inline',
  start: startOf('hashtag', (src) => {
    const m = TAG_START.exec(src)
    return m ? m.index + m[1].length : undefined
  }),
  tokenizer(src, tokens) {
    if (this.lexer.state.inLink) return undefined
    // Right after a word (C#), or after bold or a link, it's not a tag.
    const prev = tokens.at(-1)
    if (prev && prev.type !== 'br' && !(prev.type === 'text' && /[\s(]$/.test(prev.raw))) return undefined
    const m = /^#([\p{L}\p{N}_/-]+)/u.exec(src)
    const tag = m && cleanTag(m[1])
    if (!m || !tag) return undefined
    // Slashes past the tag's end (`#a/`) stay text.
    return { type: 'hashtag', raw: '#' + m[1].slice(0, m[1].indexOf(tag) + tag.length), tag }
  },
  renderer(token) {
    const { tag } = token as unknown as { tag: string }
    return `<a href="${escapeHtml(tagPath(tag))}" class="tag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</a>`
  },
}

/** ~astronomy, /projects/portfolio: a link to a channel or a folder (lib/place-links.ts), if there's one; not in a link's text. */
export const placeLink: TokenizerAndRendererExtension = {
  name: 'placeLink',
  level: 'inline',
  start: startOf('placeLink', (src) => {
    const m = PLACE_START.exec(src)
    return m ? m.index + m[1].length : undefined
  }),
  tokenizer(src, tokens) {
    if (!/^[~/]/.test(src) || this.lexer.state.inLink) return undefined
    const prev = tokens.at(-1)
    if (prev && prev.type !== 'br' && !(prev.type === 'text' && /[\s(]$/.test(prev.raw))) return undefined
    const hit = placeAtStart(src, places().find)
    return hit ? { type: 'placeLink', raw: written(hit.name), name: hit.name, place: hit.place } : undefined
  },
  renderer(token) {
    const { name, place } = token as unknown as { name: string; place: Place }
    return placeHtml(name, place)
  },
}

/** A text that may have one: any ~, or a / that isn't in a word or an address. */
const MAY_PLACE = /~|(?<![\p{L}\p{N}:/])\/:?[\p{L}\p{N}_]/u

/** A [[link]] as the wikilink extension draws it: `heading`, after `#` (a heading, or ^ and a block id), goes in the address's #. */
function wikilinkHtml(note: string, shown: string, heading?: string) {
  const hit = resolve(note)
  const hash = heading ? '#' + encodeURIComponent(heading) : ''
  return `<a href="${escapeHtml(noteHref(hit?.id ?? note) + hash)}" class="wikilink${hit ? '' : ' wikilink-missing'}" data-note="${escapeHtml(note)}"${unmarked(`${note}|${shown}`) ? ' data-unmarked' : ''}>${escapeHtml(shown)}</a>`
}

/** A [[target]] that names a file other than a note: it looks like one, and no note has that name (`Plan v1.b`). */
const isFileTarget = (note: string) => mayBeFile(note) && !resolve(note)

/**
 * A file kept in the vault: `![[photo.png]]` a picture (`|300`: that wide, as Obsidian), any other
 * file or a plain [[link]] a link to it (opens or downloads). One that isn't there says so.
 */
function fileHtml(inner: string, show: boolean) {
  const bar = inner.indexOf('|')
  const target = (bar < 0 ? inner : inner.slice(0, bar)).trim()
  const alias = bar < 0 ? '' : inner.slice(bar + 1).trim()
  // What follows # is for who shows it: a PDF's page (`#page=3`), a picture's look in an Obsidian theme (`#invert`).
  const whole = findFile(target)
  const hash = whole ? -1 : target.indexOf('#')
  const rel = whole ?? (hash > 0 ? findFile(target.slice(0, hash)) : null)
  const file = hash > 0 ? target.slice(0, hash) : target
  const name = file.slice(file.lastIndexOf('/') + 1)
  if (!rel) return `<span class="file-missing" title="Not in the notes">${escapeHtml(alias && !/^\d+(x\d+)?$/.test(alias) ? alias : name)}</span>`
  const url = escapeHtml(fileUrl(rel))
  if (show && isImageName(rel)) {
    const size = /^(\d+)(?:x(\d+))?$/.exec(alias)
    const dims = size ? ` width="${size[1]}"${size[2] ? ` height="${size[2]}"` : ''}` : ''
    const alt = escapeHtml(size || !alias ? name : alias)
    return `<a href="${url}" class="file-image" target="_blank"><img src="${url}" alt="${alt}"${dims} loading="lazy"></a>`
  }
  const at = hash > 0 && /\.pdf$/i.test(rel) ? escapeHtml('#' + encodeURI(target.slice(hash + 1))) : ''
  return `<a href="${url}${at}" class="file-link" target="_blank">📎 ${escapeHtml(alias || name)}</a>`
}

/**
 * `![[Note#^id]]`, `![[Note#Heading]]` or `![[Note]]` alone on a line: a quote of that line, section or
 * note as it is now (notes.server.ts embedSource), headed by a link to it. Inside a quote, a quote is
 * only a link (no endless nesting). One that's gone says so. Elsewhere in a line it's a link.
 */
let embedDepth = 0
const embed: TokenizerAndRendererExtension = {
  name: 'embed',
  level: 'block',
  start: startOf('embed', (src) => src.match(/^ {0,3}!\[\[/m)?.index),
  tokenizer(src) {
    const m = /^ {0,3}!\[\[([^\]\n]+?)\]\][ \t]*(?:\n+|$)/.exec(src)
    if (!m) return undefined
    return { type: 'embed', raw: m[0], target: m[1] }
  },
  renderer(token) {
    const { target } = token as unknown as { target: string }
    const bar = target.indexOf('|')
    const { note, heading } = parseLink(target)
    if (isFileTarget(note)) return `<p>${fileHtml(target, true)}</p>\n`
    const named = [note, heading?.startsWith('^') ? undefined : heading].filter(Boolean).join(' › ')
    const shown = (bar >= 0 ? target.slice(bar + 1).trim() : '') || named
    if (!note) return `<p>${escapeHtml(shown)}</p>\n`
    if (embedDepth > 0) return `<p>${wikilinkHtml(note, shown)}</p>\n`
    const src = embedSource(target.slice(0, bar >= 0 ? bar : undefined))
    if (!src.ok) {
      const what = src.why === 'note' ? 'That note isn’t there' : src.why === 'block' ? 'The quoted line is gone from it' : 'That heading is gone from it'
      return `<div class="embed embed-missing"><p class="embed-head">${wikilinkHtml(note, shown)}</p><p>${what}.</p></div>\n`
    }
    embedDepth++
    try {
      const body = draw(src.md)
      const hash = heading ? '#' + encodeURIComponent(heading) : ''
      const head = `<a href="${escapeHtml(noteHref(src.id) + hash)}" class="wikilink" data-note="${escapeHtml(src.id)}">${escapeHtml(bar >= 0 ? shown : [src.title, src.part].filter(Boolean).join(' › '))}</a>`
      // Its words can be quoted elsewhere (components/QuoteSelection.tsx), from the note quoted.
      const quote = escapeHtml(JSON.stringify({ note: src.id, label: [src.title, src.part].filter(Boolean).join(' › ') }))
      return `<div class="embed" data-embed="${escapeHtml(target)}" data-quote="${quote}"><p class="embed-head">${head}</p>${body}</div>\n`
    } finally {
      embedDepth--
    }
  },
}

/**
 * A block id at the end of a line (` ^k3f9a`, lib/blocks.ts): not shown, only marked, so a link to the
 * line (a quote's, /messages/48?b=^k3f9a) can find it in the post (components/ChannelRoute.tsx).
 */
const blockId: TokenizerAndRendererExtension = {
  name: 'blockId',
  level: 'inline',
  start: startOf('blockId', (src) => {
    const i = src.search(/[ \t]\^[A-Za-z0-9-]+[ \t]*(?:\n|$)/)
    return i < 0 ? undefined : i
  }),
  tokenizer(src) {
    const m = /^[ \t]+\^[A-Za-z0-9-]+[ \t]*(?=\n|$)/.exec(src)
    return m ? { type: 'blockId', raw: m[0], id: m[0].trim().slice(1) } : undefined
  },
  renderer: (token) => `<span data-block="${escapeHtml((token as unknown as { id: string }).id)}"></span>`,
}

/** ==highlighted== (lib/marks.ts). */
const highlight: TokenizerAndRendererExtension = {
  name: 'highlight',
  level: 'inline',
  start: startOf('highlight', (src) => src.match(/(?<!=)==(?![\s=])/)?.index),
  tokenizer(src, tokens) {
    if (tokens.at(-1)?.raw.endsWith('=')) return undefined
    const m = HIGHLIGHT.exec(src)
    return m ? { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined
  },
  renderer(token) {
    return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`
  },
}

/** %%A comment%%, as it's written, quieter: never hidden (lib/marks.ts). */
const commentHtml = (raw: string) => `<span class="comment">${escapeHtml(raw.trim()).replace(/\n/g, '<br>')}</span>`
const comment: TokenizerAndRendererExtension = {
  name: 'comment',
  level: 'inline',
  start: startOf('comment', (src) => src.match(/%%/)?.index),
  tokenizer(src) {
    const m = COMMENT.exec(src)
    return m ? { type: 'comment', raw: m[0] } : undefined
  },
  renderer: (token) => commentHtml(token.raw),
}
/** Where the line `find` (from its line break) matches starts. Not `^`: marked asks from inside a line. */
const lineStart = (src: string, find: RegExp) => {
  const at = src.search(find)
  return at < 0 ? undefined : at + 1
}
const commentBlock: TokenizerAndRendererExtension = {
  name: 'commentBlock',
  level: 'block',
  start: startOf('commentBlock', (src) => lineStart(src, /\n {0,3}%%[ \t]*(?:\n|$)/)),
  tokenizer(src) {
    const m = /^ {0,3}%%[ \t]*(?:\n[\s\S]*?%%[ \t]*(?:\n+|$)|\n[\s\S]*$|$)/.exec(src)
    return m ? { type: 'commentBlock', raw: m[0] } : undefined
  },
  renderer: (token) => `<p>${commentHtml(token.raw)}</p>\n`,
}

/**
 * Footnotes (lib/footnotes.ts): a number where each is named, and their words in a list at the text's end (withFootnotes).
 * The number and its ↩ are buttons (hooks/use-open-note.ts): an address with # in it would be another page's to go back to.
 */
type Footnotes = { words: Map<string, Token[]>; order: { key: string; tokens: Token[] }[] }
/** Of the text being drawn; a quoted note has its own. */
let footnotes: Footnotes | null = null
const footnoteNumber = (key: string, tokens: Token[]) => {
  const at = footnotes!.order.findIndex((f) => f.key === key)
  return at >= 0 ? at + 1 : footnotes!.order.push({ key, tokens })
}
const footnoteRef = (n: number) => `<sup><button type="button" class="footnote" data-footnote="${n}" aria-label="Footnote ${n}">${n}</button></sup>`

const footnote: TokenizerAndRendererExtension = {
  name: 'footnote',
  level: 'inline',
  start: startOf('footnote', (src) => src.match(/\[\^[^\]\s[]|\^\[/)?.index),
  tokenizer(src) {
    const named = FOOTNOTE.exec(src)
    if (named) return { type: 'footnote', raw: named[0], key: footnoteKey(named[1]) }
    const m = INLINE_FOOTNOTE.exec(src)
    return m ? { type: 'footnote', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined
  },
  renderer(token) {
    const { key, tokens, raw } = token as unknown as { key?: string; tokens?: Token[]; raw: string }
    // Its own, by a key no name can be.
    if (key === undefined) return footnotes ? footnoteRef(footnoteNumber(` ${footnotes.order.length}`, [{ type: 'paragraph', raw, text: raw, tokens: tokens ?? [] } as Tokens.Paragraph])) : escapeHtml(raw)
    const words = footnotes?.words.get(key)
    // One with no words is only text.
    return words ? footnoteRef(footnoteNumber(key, words)) : escapeHtml(raw)
  },
}
const footnoteWords: TokenizerAndRendererExtension = {
  name: 'footnoteWords',
  level: 'block',
  start: startOf('footnoteWords', (src) => lineStart(src, /\n {0,3}\[\^[^\]\s[]{1,200}\]:/)),
  tokenizer(src) {
    const m = FOOTNOTE_WORDS.exec(src)
    if (!m) return undefined
    const lineEnd = (from: number) => (src.indexOf('\n', from) + 1 || src.length + 1) - 1
    let end = lineEnd(0)
    for (let at = end + 1, blank = false; at < src.length; ) {
      const to = lineEnd(at)
      const line = src.slice(at, to)
      if (!line.trim()) blank = true
      else if (footnoteGoesOn(line, blank)) {
        end = to
        blank = false
      } else break
      at = to + 1
    }
    const text = src.slice(m[0].length, end).replace(/^(?: {1,4}|\t)/gm, '')
    return { type: 'footnoteWords', raw: src.slice(0, end) + (/^\n+/.exec(src.slice(end))?.[0] ?? ''), key: footnoteKey(m[1]), tokens: this.lexer.blockTokens(text, []) }
  },
  renderer(token) {
    const { key, tokens } = token as unknown as { key: string; tokens: Token[] }
    // At the end. A second one by the same name stays where it is: nothing written is left out.
    return !footnotes || footnotes.words.get(key) === tokens ? '' : `<div>${escapeHtml(`[^${key}]:`)} ${this.parser.parse(tokens)}</div>\n`
  },
}

/** A text drawn, its footnotes at the end. */
function draw(md: string) {
  const outer = footnotes
  const mine: Footnotes = (footnotes = { words: new Map(), order: [] })
  try {
    const tokens = marked.lexer(md)
    if (md.includes(']:'))
      marked.walkTokens(tokens, (t) => {
        const { type, key, tokens: words } = t as unknown as { type: string; key: string; tokens: Token[] }
        if (type === 'footnoteWords' && !mine.words.has(key)) mine.words.set(key, words)
      })
    const body = marked.parser(tokens)
    if (!mine.words.size && !mine.order.length) return body
    let list = ''
    let drawn = 0
    const rest = () => {
      // Drawing one can name another.
      for (; drawn < mine.order.length; drawn++) {
        const n = drawn + 1
        const back = `<button type="button" class="footnote-back" data-footnote="${n}" aria-label="Back to the text">↩</button>`
        const words = marked.parser(mine.order[drawn].tokens).trimEnd()
        list += `<li data-footnote="${n}">${words.endsWith('</p>') ? `${words.slice(0, -4)} ${back}</p>` : words + back}</li>\n`
      }
    }
    rest()
    for (const [key, words] of mine.words) {
      footnoteNumber(key, words)
      rest()
    }
    return `${body}<ol class="footnotes">\n${list}</ol>\n`
  } finally {
    footnotes = outer
  }
}

/**
 * Whether pictures from the web load by themselves in what's being rendered. Fetching one tells its site the
 * address, and the text may be from a job that reads the notes and has no web: it could put notes in an address,
 * and Nocha would send them out. So only where that's no news (message-view.server.ts loadsWeb); else a button
 * shows it (hooks/use-open-note.ts). Never in a quoted note, whoever quotes it.
 */
let webPictures = false

/** A quote's last line, `— ` and a link to a note that's there or to a message. */
const QUOTE_SOURCE = /(?:<p>|<br>\n?)— <a href="[^"]*" class="(?:wikilink"[^>]*|nocha-link")>(?:(?!<\/a>).)*<\/a><\/p>\s*$/

/** The time an item starts with (`- 20:27 packing`), as the editor draws it. */
const STAMP = /^(<li>(?:<p>)?(?:<input[^>]*>)?(?:<span class="done">)?)(\d{1,2}:\d{2}) /
const STAMPED = '$1<span class="entry-time">$2 </span>'
const AFTER_BOX = /^((?:<p>)?<input[^>]*>) /

/** A ticked item's own words, struck out in a note (.done in styles.css). */
const struck = (body: string) => body.replace(/^((?:<p>)?<input[^>]*>)((?:(?!<\/?(?:p|ul|ol|div|pre|blockquote|details|table|h\d)\b)[\s\S])+)/, '$1<span class="done">$2</span>')

/** A to-do's item with its details as in the editor: "📅 Today 14:00", not the text they're written in. */
function withChips(body: string, text: string, done: boolean) {
  // Its own words, before a list inside it.
  const nested = body.search(/<[uo]l[ >]/)
  let own = nested < 0 ? body : body.slice(0, nested)
  for (const c of todoChips(text, ymd(new Date()), done)) {
    const raw = escapeHtml(text.slice(c.from, c.to))
    const at = c.label ? own.lastIndexOf(raw) : own.indexOf(raw)
    if (at >= 0) own = own.slice(0, at) + (c.label && `<span class="${c.look}">${escapeHtml(c.label)}</span>`) + own.slice(at + raw.length)
  }
  return nested < 0 ? own : own + body.slice(nested)
}

const marked = new Marked({
  gfm: true,
  extensions: [embed, commentBlock, footnoteWords, footnote, wikilink, hashtag, placeLink, blockId, highlight, comment],
  // A line break in the markdown stays a line break, so "one line each" lists don't run together.
  breaks: true,
  renderer: {
    // A checklist item (`- ( ) milk`, lib/editor-blocks.ts): a square box, read only here.
    listitem(item) {
      let body = this.parser.parse(item.tokens)
      const check = /^\(([ xX])\)(?:\s|$)/.exec(item.text)
      if (check) body = body.replace(/^(<p>)?\([ xX]\)\s?/, (_all, p = '') => `${p}<input type="checkbox" class="checklist" disabled${check[1] === ' ' ? '' : ' checked'}>`)
      // A to-do in progress or cancelled, `- [/] text`: markdown knows only [ ] and [x].
      const status = /^\[([/-])\](?=\s|$)/.exec(item.text)
      if (status) body = body.replace(/^(<p>)?\[[/-]\]\s?/, (_all, p = '') => `${p}<input type="checkbox" class="todo-${statusOf(status[1])}" disabled>`)
      const task = item.task || !!status
      const done = check ? check[1] !== ' ' : status ? isClosed(statusOf(status[1])) : !!item.checked
      if (task) body = withChips(body, item.text.split('\n')[0], done)
      if (task || check) return `<li>${done ? struck(body.replace(AFTER_BOX, '$1')) : body.replace(AFTER_BOX, '$1')}</li>\n`.replace(STAMP, STAMPED)
      const li = `<li>${body}</li>\n`
      return STAMP.test(li) ? li.replace(STAMP, STAMPED).replace('<li>', '<li class="entry">') : li
    },
    html({ text }) {
      return escapeHtml(text)
    },
    link({ href, title, tokens }) {
      let text = this.parser.parseInline(tokens)
      // A bare URL as link text is shown short: youtube.com/watch
      if (text === escapeHtml(href) || text === href) text = escapeHtml(shortUrl(href))
      // A page of Nocha (lib/nocha-links.ts), not a new tab: a message or a note opens beside, any other in place, as a pill.
      if (isNochaLink(href)) return `<a href="${escapeHtml(href)}" class="nocha-link${goesToPage(href) ? ' page-link' : ''}">${text}</a>`
      if (!/^(https?:|mailto:)/i.test(href)) return text
      const t = title ? ` title="${escapeHtml(title)}"` : ''
      return `<a href="${escapeHtml(href)}"${t} target="_blank" rel="noopener noreferrer">${text}</a>`
    },
    // A picture from the web goes through Nocha (api/img.ts): its site sees Nocha, not who reads the post.
    image({ href, text }) {
      // ![](Attachments/photo.png): a picture in the vault, as Obsidian allows too.
      if (!/^https?:/i.test(href)) {
        let target = href
        try {
          target = decodeURIComponent(href)
        } catch {}
        return isImageName(target) ? fileHtml(text ? `${target}|${text}` : target, true) : escapeHtml(text)
      }
      if (webPictures && !embedDepth) return `<img src="${escapeHtml(viaNocha(href))}" alt="${escapeHtml(text)}" loading="lazy">`
      const from = shortUrl(href).split('/')[0]
      return `<button type="button" class="web-picture" data-src="${escapeHtml(viaNocha(href))}" data-alt="${escapeHtml(text)}" title="${escapeHtml(href)}">Show picture from ${escapeHtml(from)}</button>`
    },
    // Obsidian's callouts: `> [!info] Title` is a box with a title; `> [!quote]- Title` is folded
    // (a <details>), `[!quote]+` the same but open. Any other quote stays a quote.
    blockquote({ tokens }) {
      const inner = this.parser.parse(tokens)
      const m = /^<p>\[!([a-z][\w-]*)\]([+-]?)[ \t]*(.*?)(<br>\n?|<\/p>\n?)/i.exec(inner)
      // One that says where it's from (lib/quote.ts): a click anywhere on it goes there (hooks/use-open-note.ts).
      if (!m) return `<blockquote${QUOTE_SOURCE.test(inner) ? ' class="quote-from"' : ''}>\n${inner}</blockquote>\n`
      const [all, type, fold, title, end] = m
      const kind = type.toLowerCase()
      const head = title.trim() || kind[0].toUpperCase() + kind.slice(1)
      const rest = (end.startsWith('<br>') ? '<p>' : '') + inner.slice(all.length)
      const body = rest.replace(/^<p><\/p>\n?/, '')
      if (fold)
        return `<details class="callout" data-callout="${escapeHtml(kind)}"${fold === '+' ? ' open' : ''}><summary>${head}</summary>${body}</details>\n`
      return `<div class="callout" data-callout="${escapeHtml(kind)}"><p class="callout-title">${head}</p>${body}</div>\n`
    },
  },
})

/**
 * Rendered messages, by their markdown. [[Links]] depend on which notes exist, so it starts over
 * whenever the notes change (notesVersion); pages re-render the same messages on every live update.
 */
let rendered = { version: -1, html: new Map<string, string>(), bytes: 0 }
const MAX_RENDERED = 2000
/** What the cache may hold, markdown and HTML together (a post can be 1 MiB): about 32 MB of text. */
const MAX_RENDERED_CHARS = 16_000_000
/** A message bigger than this isn't kept: rendered each time instead. */
const MAX_KEPT_CHARS = 1_000_000

/** Longest one text may take to draw: most take a few ms. */
const DRAW_MS = 2000
/** Those that couldn't be drawn in time, or are nested too deep: not tried again, whatever changes in the notes. */
const hopeless = new Set<string>()

/** `work` on a text, or `instead` when it takes too long or goes too deep. */
function withinReason<T>(md: string, work: () => T, instead: () => T, ms = DRAW_MS): T {
  const long = md.length > 1000
  const id = long ? `${ms} ${hashOf(md)}` : ''
  if (long && hopeless.has(id)) return instead()
  try {
    return long ? indexHeld(() => limited(ms, work)) : work()
  } catch (e) {
    console.error(`markdown: a text of ${md.length} characters is shown as it's written:`, e instanceof Error ? e.message : e)
    if (long) {
      if (hopeless.size > 10_000) hopeless.clear()
      hopeless.add(id)
    }
    return instead()
  }
}

/** A text as it's written. */
const asWritten = (md: string) => `<pre class="whitespace-pre-wrap">${escapeHtml(md)}</pre>`

export function renderMarkdown(md: string, { pictures = false } = {}) {
  const version = notesVersion()
  if (rendered.version !== version) rendered = { version, html: new Map(), bytes: 0 }
  // A ~name is a link only while there's a channel or folder it names; a to-do's day is "Today" only today.
  const key = (pictures ? '+' : '-') + md + (MAY_PLACE.test(md) ? '\0' + places().key : '') + (/[📅✅]/u.test(md) ? '\0' + ymd(new Date()) : '')
  let html = rendered.html.get(key)
  if (html === undefined) {
    webPictures = pictures
    try {
      html = withinReason(md, () => draw(md), () => asWritten(md))
    } finally {
      webPictures = false
      // Stopped halfway, these stay as they were then.
      embedDepth = 0
      footnotes = null
    }
    const size = md.length + html.length
    if (size > MAX_KEPT_CHARS) return html
    if (rendered.html.size >= MAX_RENDERED || rendered.bytes + size > MAX_RENDERED_CHARS) rendered = { version, html: new Map(), bytes: 0 }
    rendered.html.set(key, html)
    rendered.bytes += size
  }
  return html
}

/** Tests: how much the cache holds. */
export const renderedCache = () => ({ entries: rendered.html.size, chars: rendered.bytes })

/** One line for previews: the '# title', else the first plain line (or its first heading, with nothing else in it), without markdown. */
export function preview(md: string) {
  const lines = withoutComments(md.slice(0, 20_000)).split('\n').map((l) => l.trim()).filter(Boolean)
  const line = lines.find((l) => l.startsWith('# '))?.slice(2) ?? lines.find((l) => !/^#{1,6}\s/.test(l)) ?? lines[0]?.replace(/^#{1,6}\s+/, '') ?? ''
  return withoutMarks(line.slice(0, 2000))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/!?\[\[([^\]\n]+?)\]\]/g, (_all, inner: string) => linkLabel(inner))
    .replace(/[*_`]/g, '')
    .slice(0, 140)
}

type MessageLink = { url: string; title: string }

// Link text that says nothing about what's behind it.
// A leading ▶ or other symbol doesn't count: "▶ Watch — Arsenal, 2:01" is still just "watch".
const GENERIC = /^[^\p{L}\p{N}]*(read more|more|details|link|here|source|watch|video|read|backup|article|full story|open|clip|highlights)\b/iu

/** A block's text without its links, markdown or bare URLs: the context a link sits in. */
const context = (raw: string) =>
  raw
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<?https?:\/\/\S+/g, ' ')
    .replace(/[*_`#>|]/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Enough to say what a link is about: not just "(Serie A, 2:23)". */
const saysEnough = (s: string) => s.length >= 15 && !/^\(.*\)$/.test(s)

const clip = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/**
 * The http(s) links in a message, in order, each once: what "Read later" can save from it.
 * The title is the link text, or, when that's a bare URL or "Read more", the text just before
 * the link (or before that, if it's only "(2:23)"), so the Read later list says what it's about.
 */
export function links(md: string): readonly MessageLink[] {
  let found = linksOf.get(md)
  if (!found) {
    found = withinReason(md, () => findLinks(md), () => [], LINKS_MS)
    if (md.length > MAX_KEPT_CHARS) return found
    if (linksOf.size >= MAX_RENDERED || linksChars + md.length > MAX_RENDERED_CHARS) {
      linksOf.clear()
      linksChars = 0
    }
    linksOf.set(md, found)
    linksChars += md.length
  }
  return found
}

/** Links by their markdown (pages ask for the same messages' on every live update); they don't depend on the notes. */
const linksOf = new Map<string, readonly MessageLink[]>()
let linksChars = 0
const LINKS_MS = 1000

function findLinks(md: string): MessageLink[] {
  const out = new Map<string, string>()
  let lastContext = ''
  const visitBlock = (block: Token) => {
    if (block.type === 'list') return (block as Tokens.List).items.forEach(visitBlock)
    if (block.type === 'blockquote') return (block as Tokens.Blockquote).tokens.forEach(visitBlock)
    let cursor = 0
    const found: Tokens.Link[] = []
    marked.walkTokens([block], (t) => void (t.type === 'link' && found.push(t as Tokens.Link)))
    for (const t of found) {
      const at = block.raw.indexOf(t.raw, cursor)
      const before = context(block.raw.slice(cursor, at < 0 ? cursor : at))
      if (saysEnough(before)) lastContext = before
      cursor = at < 0 ? cursor : at + t.raw.length
      if (!/^https?:/i.test(t.href) || out.has(t.href)) continue
      const text = context(t.text)
      const useful = text.length > 3 && !GENERIC.test(text) && text !== t.href
      out.set(t.href, clip(useful ? text : lastContext || shortUrl(t.href)))
    }
    const rest = context(block.raw.slice(cursor))
    if (saysEnough(rest)) lastContext = rest
  }
  marked.lexer(md).forEach(visitBlock)
  return [...out].map(([url, title]) => ({ url, title }))
}

/** youtube.com/watch: how a bare URL is shown. */
export function shortUrl(href: string) {
  try {
    const u = new URL(href)
    return u.hostname.replace(/^www\./, '') + (u.pathname.length > 25 ? u.pathname.slice(0, 24) + '…' : u.pathname.length > 1 ? u.pathname : '')
  } catch {
    return href
  }
}
