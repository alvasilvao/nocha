// Markdown → HTML for messages. Raw HTML in the markdown is shown as text, and only
// http(s)/mailto links are kept (and links to a message in Nocha, /messages/48), because bots write text
// they found on the web.
import { Marked } from 'marked'
import type { Token, TokenizerAndRendererExtension, Tokens } from 'marked'
import { startOf } from './marked-starts.server'
import { embedSource, notesVersion, resolve } from './notes.server'
import { fileUrl, findFile, isImageName } from './attachments.server'
import { viaNocha } from './link-titles.server'
import { linkLabel, noteSlug, parseLink, unmarked } from '#/lib/note-links'
import { escapeHtml } from '#/lib/html'
import { COMMENT, HIGHLIGHT, withoutComments, withoutHighlights } from '#/lib/marks'
import { PLACE_START, placeAtStart, written } from '#/lib/place-links'
import type { Place } from '#/lib/place-links'
import { goesToPage, isNochaLink } from '#/lib/nocha-links'
import { placeHtml, places } from './places.server'
import { cleanTag, tagPath } from '#/lib/tags'
import { ymd } from '#/lib/dates'
import { todoChips } from '#/lib/todo-fields'

/** A note's page: /notes/<its slug>, each part URL-encoded. */
export const notePath = (id: string) => '/notes/' + noteSlug(id).split('/').map(encodeURIComponent).join('/')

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
const MAY_PLACE = /~|(?<![\p{L}\p{N}:/])\/[\p{L}\p{N}_]/u

/** A [[link]] as the wikilink extension draws it: `heading`, after `#` (a heading, or ^ and a block id), goes in the address's #. */
function wikilinkHtml(note: string, shown: string, heading?: string) {
  const hit = resolve(note)
  const hash = heading ? '#' + encodeURIComponent(heading) : ''
  return `<a href="${escapeHtml(notePath(hit?.id ?? note) + hash)}" class="wikilink${hit ? '' : ' wikilink-missing'}" data-note="${escapeHtml(note)}"${unmarked(`${note}|${shown}`) ? ' data-unmarked' : ''}>${escapeHtml(shown)}</a>`
}

/** A [[target]] that names a file other than a note: it has an extension that isn't .md. */
const isFileTarget = (note: string) => /\.[a-z0-9]{1,5}$/i.test(note) && !/\.md$/i.test(note)

/**
 * A file kept in the vault: `![[photo.png]]` a picture (`|300`: that wide, as Obsidian), any other
 * file or a plain [[link]] a link to it (opens or downloads). One that isn't there says so.
 */
function fileHtml(inner: string, show: boolean) {
  const bar = inner.indexOf('|')
  const target = (bar < 0 ? inner : inner.slice(0, bar)).trim()
  const alias = bar < 0 ? '' : inner.slice(bar + 1).trim()
  const rel = findFile(target)
  const name = target.slice(target.lastIndexOf('/') + 1)
  if (!rel) return `<span class="file-missing" title="Not in the notes">${escapeHtml(alias && !/^\d+(x\d+)?$/.test(alias) ? alias : name)}</span>`
  const url = escapeHtml(fileUrl(rel))
  if (show && isImageName(rel)) {
    const size = /^(\d+)(?:x(\d+))?$/.exec(alias)
    const dims = size ? ` width="${size[1]}"${size[2] ? ` height="${size[2]}"` : ''}` : ''
    const alt = escapeHtml(size || !alias ? name : alias)
    return `<a href="${url}" class="file-image" target="_blank"><img src="${url}" alt="${alt}"${dims} loading="lazy"></a>`
  }
  return `<a href="${url}" class="file-link" target="_blank">📎 ${escapeHtml(alias || name)}</a>`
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
      const body = marked.parse(src.md, { async: false }) as string
      const hash = heading ? '#' + encodeURIComponent(heading) : ''
      const head = `<a href="${escapeHtml(notePath(src.id) + hash)}" class="wikilink" data-note="${escapeHtml(src.id)}">${escapeHtml(bar >= 0 ? shown : [src.title, src.part].filter(Boolean).join(' › '))}</a>`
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
const commentBlock: TokenizerAndRendererExtension = {
  name: 'commentBlock',
  level: 'block',
  start: startOf('commentBlock', (src) => src.match(/^ {0,3}%%[ \t]*$/m)?.index),
  tokenizer(src) {
    const m = /^ {0,3}%%[ \t]*(?:\n[\s\S]*?%%[ \t]*(?:\n+|$)|\n[\s\S]*$|$)/.exec(src)
    return m ? { type: 'commentBlock', raw: m[0] } : undefined
  },
  renderer: (token) => `<p>${commentHtml(token.raw)}</p>\n`,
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
    const at = own.lastIndexOf(raw)
    if (at >= 0) own = `${own.slice(0, at)}<span class="${c.look}">${escapeHtml(c.label)}</span>${own.slice(at + raw.length)}`
  }
  return nested < 0 ? own : own + body.slice(nested)
}

const marked = new Marked({
  gfm: true,
  extensions: [embed, commentBlock, wikilink, hashtag, placeLink, blockId, highlight, comment],
  // A line break in the markdown stays a line break, so "one line each" lists don't run together.
  breaks: true,
  renderer: {
    // A checklist item (`- ( ) milk`, lib/editor-blocks.ts): a square box, read only here.
    listitem(item) {
      let body = this.parser.parse(item.tokens)
      const check = /^\(([ xX])\)(?:\s|$)/.exec(item.text)
      if (check) body = body.replace(/^(<p>)?\([ xX]\)\s?/, (_all, p = '') => `${p}<input type="checkbox" class="checklist" disabled${check[1] === ' ' ? '' : ' checked'}>`)
      const done = check ? check[1] !== ' ' : !!item.checked
      if (item.task) body = withChips(body, item.text.split('\n')[0], done)
      if (item.task || check) return `<li>${done ? struck(body.replace(AFTER_BOX, '$1')) : body.replace(AFTER_BOX, '$1')}</li>\n`.replace(STAMP, STAMPED)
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

export function renderMarkdown(md: string, { pictures = false } = {}) {
  const version = notesVersion()
  if (rendered.version !== version) rendered = { version, html: new Map(), bytes: 0 }
  // A ~name is a link only while there's a channel or folder it names; a to-do's day is "Today" only today.
  const key = (pictures ? '+' : '-') + md + (MAY_PLACE.test(md) ? '\0' + places().key : '') + (/[📅✅]/u.test(md) ? '\0' + ymd(new Date()) : '')
  let html = rendered.html.get(key)
  if (html === undefined) {
    webPictures = pictures
    try {
      html = marked.parse(md, { async: false }) as string
    } finally {
      webPictures = false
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
  const lines = withoutComments(md).split('\n').map((l) => l.trim()).filter(Boolean)
  const line = lines.find((l) => l.startsWith('# '))?.slice(2) ?? lines.find((l) => !/^#{1,6}\s/.test(l)) ?? lines[0]?.replace(/^#{1,6}\s+/, '') ?? ''
  return withoutHighlights(line)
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
    found = findLinks(md)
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
