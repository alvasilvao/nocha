// A web page as markdown, for a run's web_fetch (lib/pi-rules.ts): the page on stdin, its address as the argument, and
// "whole" after it for all of the page. Else it's the article when that's most of the page, as on a news story; a
// page that's a list (a front page, search results, a forum) keeps all but its menus.
// It runs in the run's own confinement, apart from pi and with a time limit: a page can be made to be slow.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../web/package.json', import.meta.url))
const { Readability } = require('@mozilla/readability')
const { parseHTML } = require('linkedom')
const TurndownService = require('turndown')

const MOST = 0.5 // of the page's text: an article with less than this leaves out what the page is about
const NEVER = 'script, style, noscript, template, svg, iframe, [hidden]'
const MENUS = 'nav, footer, [role="navigation"], [role="contentinfo"]'

function address(raw, base) {
  try {
    const u = new URL(raw, base)
    return /^https?:$/.test(u.protocol) ? u.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null
  } catch {
    return null
  }
}

function markdown(html, url) {
  const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' })
  turndown.escape = (s) => s // it's read by a model, not rendered
  turndown.addRule('link', {
    filter: 'a',
    replacement: (text, node) => {
      const raw = node.getAttribute('href') ?? ''
      const href = raw && !raw.startsWith('#') ? address(raw, url) : null
      const said = text.replace(/\s+/g, ' ').trim()
      return href && said ? `[${said}](${href})` : text
    },
  })
  turndown.addRule('picture', { filter: 'img', replacement: (_text, node) => (node.getAttribute('alt') ?? '').trim() })
  // A table of data is a line per row; one that only lays the page out isn't a table.
  const lays = (cell) => cell.querySelector('table, p, div, ul, ol, pre, h1, h2, h3') !== null
  turndown.addRule('cell', {
    filter: ['td', 'th'],
    replacement: (text, node) => (lays(node) ? `\n\n${text}\n\n` : ` ${text.replace(/\s+/g, ' ').trim()} |`),
  })
  turndown.addRule('row', { filter: 'tr', replacement: (text) => (text.startsWith(' ') ? `\n|${text}` : `\n${text}`) })
  return turndown.turndown(html).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}

const letters = (s) => (s ?? '').replace(/\s+/g, '').length

function pageText(html, url, whole) {
  // A piece of a page has no <body>, and linkedom would make its first tag the page.
  const source = /<body\b/i.test(html) ? html : `<html><body>${html}</body></html>`
  const { document } = parseHTML(source)
  const title = (document.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim()
  for (const el of document.querySelectorAll(whole ? NEVER : `${NEVER}, ${MENUS}`)) el.remove()
  document.querySelector('title')?.remove()
  const all = document.body ?? document.documentElement
  let content = all.innerHTML
  let note = ''
  if (!whole) {
    const size = letters(all.textContent)
    const found = new Readability(document).parse() // changes the document: after `content`
    const share = letters(found?.textContent) / (size || 1)
    if (found?.content && share >= MOST) {
      content = found.content
      if (share < 0.95) note = "\n\n[The page's main text. whole: true gives the rest of the page too.]"
    }
  }
  const text = markdown(content, url)
  return text && `${title ? `Title: ${title}\n\n` : ''}${text}${note}`
}

process.stdout.write(pageText(readFileSync(0, 'utf8'), process.argv[2], process.argv[3] === 'whole'))
