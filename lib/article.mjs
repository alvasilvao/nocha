// A web page's article as markdown: the page on stdin, its address as the argument, the markdown on stdout (nothing:
// no article in it). web/src/server/article.server.ts runs it apart from Nocha, with a time limit.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../web/package.json', import.meta.url))
const { Readability } = require('@mozilla/readability')
const { parseHTML } = require('linkedom')
const TurndownService = require('turndown')

const MIN_TEXT = 500 // less than this isn't an article: a video page, a login wall, an app
const MAX_MARKDOWN = 300_000

const httpUrl = (raw, base) => {
  if (!raw) return null
  try {
    const u = new URL(raw, base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null
  } catch {
    return null
  }
}

/** A page's article as markdown, or null when there's no article in it. */
function articleMarkdown(html, pageUrl) {
  const { document } = parseHTML(html)
  const found = new Readability(document).parse()
  if (!found?.content || (found.textContent ?? '').trim().length < MIN_TEXT) return null

  const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' })
  const escape = turndown.escape.bind(turndown)
  turndown.escape = (s) => escape(s).replace(/[#<|~^%$]|=(?==)|(?<==)=/g, '\\$&')
  turndown.remove(['script', 'style', 'iframe', 'form', 'button'])
  turndown.addRule('link', {
    filter: 'a',
    replacement: (text, node) => {
      const href = httpUrl(node.getAttribute('href'), pageUrl)
      return href && text.trim() ? `[${text}](${href})` : text
    },
  })
  turndown.addRule('picture', {
    filter: 'img',
    replacement: (_text, node) => {
      const src = httpUrl(node.getAttribute('src'), pageUrl)
      return src ? `![${turndown.escape(node.getAttribute('alt') ?? '').replace(/\s+/g, ' ')}](${src})` : ''
    },
  })
  // No language on a code block: Obsidian's plugins run some (dataview, tasks).
  turndown.addRule('code', {
    filter: 'pre',
    replacement: (_text, node) => {
      const code = (node.textContent ?? '').replace(/\n+$/, '')
      const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)))
      return `\n\n${fence}\n${code}\n${fence}\n\n`
    },
  })
  // Nor what they run inside a line: `= …`, `$= …` (dataview), <% … %> (templater). As words, not code.
  turndown.addRule('inlineCode', {
    filter: (node) => node.nodeName === 'CODE' && !node.closest('pre') && /^\s*\$?=|<%/.test(node.textContent ?? ''),
    replacement: (_text, node) => turndown.escape((node.textContent ?? '').replace(/\s+/g, ' ')),
  })
  return turndown.turndown(found.content).slice(0, MAX_MARKDOWN) || null
}

process.stdout.write(articleMarkdown(readFileSync(0, 'utf8'), process.argv[2]) ?? '')
