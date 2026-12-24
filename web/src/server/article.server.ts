// A saved link's text, kept in the notes (Reading/<title>.md) so it can be read in Nocha, offline, and
// after the page is gone. Server only.
//
// All of it is a stranger's text: what could turn into something in the vault (a link, a tag, a to-do,
// HTML, a plugin's code block) is escaped, and jobs may not read the folder (lib/claude_run.py).
import fs from 'node:fs'
import path from 'node:path'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import TurndownService from 'turndown'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { fetchPage } from './link-titles.server'
import { renderMarkdown } from './markdown.server'
import { createNote, readNoteFile } from './notes.server'
import { ROOT, folders } from './paths.server'

const MIN_TEXT = 500 // less than this isn't an article: a video page, a login wall, an app
const MAX_MARKDOWN = 300_000

const httpUrl = (raw: string | null, base: string) => {
  if (!raw) return null
  try {
    const u = new URL(raw, base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null
  } catch {
    return null
  }
}

/** A page's article as markdown, or null when there's no article in it. */
export function articleMarkdown(html: string, pageUrl: string): string | null {
  const { document } = parseHTML(html)
  const found = new Readability(document as unknown as Document).parse()
  if (!found?.content || (found.textContent ?? '').trim().length < MIN_TEXT) return null

  const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' })
  const escape = turndown.escape.bind(turndown)
  turndown.escape = (s) => escape(s).replace(/[#<|~^%$]|=(?==)|(?<==)=/g, '\\$&')
  turndown.remove(['script', 'style', 'iframe', 'form', 'button'])
  turndown.addRule('link', {
    filter: 'a',
    replacement: (text, node) => {
      const href = httpUrl((node as Element).getAttribute('href'), pageUrl)
      return href && text.trim() ? `[${text}](${href})` : text
    },
  })
  turndown.addRule('picture', {
    filter: 'img',
    replacement: (_text, node) => {
      const src = httpUrl((node as Element).getAttribute('src'), pageUrl)
      return src ? `![${turndown.escape((node as Element).getAttribute('alt') ?? '').replace(/\s+/g, ' ')}](${src})` : ''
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
  return turndown.turndown(found.content).slice(0, MAX_MARKDOWN) || null
}

const fileName = (title: string) =>
  title
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '')
    .slice(0, 80)
    .replace(/[. ]+$/, '') || 'Article'

/** Notes a folder articles are written to: jobs stay out of it even after [folders] names another. */
function noteFolder(folder: string) {
  const file = path.join(ROOT, 'state', 'reading-folders')
  const had = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []
  if (had.includes(folder)) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, folder + '\n')
}

/**
 * A note in the articles' folder that names its page, as the reading view shows it: the text without
 * the properties and the link to the original (the view has its own). Null for any other note.
 */
export function readingView(id: string, body: string) {
  if (!id.startsWith(`${folders().reading}/`)) return null
  const head = /^---\n([\s\S]*?)\n---\n/.exec(body)
  const said = head && /^url: (.+)$/m.exec(head[1])?.[1]
  if (!head || !said) return null
  const url = httpUrl(said.replace(/^"|"$/g, ''), 'http://invalid/')
  if (!url) return null
  const text = body.slice(head[0].length).replace(/^\s*\[Original\]\([^)\n]*\)\n/, '')
  return { url, site: new URL(url).hostname.replace(/^www\./, ''), html: renderMarkdown(text, { pictures: true }) }
}

const g = globalThis as unknown as { __nochaArticles?: Map<string, Promise<string | null>> }
const inFlight = (g.__nochaArticles ??= new Map())

/** The note holding a saved link's text, if it's there. */
export function articleOf(id: string | null) {
  return id && readNoteFile(id) !== null ? id : null
}

/** Fetches a saved link's article into the notes (once). The note's id, or null. Never throws. */
export function saveArticle(url: string, fetcher = fetchPage): Promise<string | null> {
  const going = inFlight.get(url)
  if (going) return going
  const run = (async () => {
    const saved = () =>
      stmt("SELECT article, COALESCE(page_title, title) AS title, channel_id, created_at FROM saved WHERE kind = 'read' AND url = ?").get(url) as
        | { article: string | null; title: string; channel_id: string | null; created_at: number }
        | undefined
    const had = articleOf(saved()?.article ?? null)
    if (had) return had
    const page = await fetcher(url)
    const text = page && articleMarkdown(page.html, page.url)
    const row = saved()
    if (!text || !row) return null
    const folder = folders().reading
    const name = fileName(row.title === url ? new URL(url).hostname : row.title)
    const head = `---\nurl: ${JSON.stringify(url)}\nsaved: ${new Date(row.created_at).toISOString().slice(0, 10)}\n---\n`
    const body = `${head}[Original](${httpUrl(url, url)})\n\n${text}\n`
    let id = `${folder}/${name}`
    for (let n = 2; readNoteFile(id) !== null; n++) id = `${folder}/${name} ${n}`
    noteFolder(folder)
    createNote(id, body)
    stmt("UPDATE saved SET article = ? WHERE kind = 'read' AND url = ?").run(id, url)
    notify(row.channel_id ?? 'sidebar')
    return id
  })()
    .catch((e) => {
      console.error('read later article:', e)
      return null
    })
    .finally(() => inFlight.delete(url))
  inFlight.set(url, run)
  return run
}
