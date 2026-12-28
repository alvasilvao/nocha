// A saved link's text, kept in the notes (Reading/<title>.md) so it can be read in Nocha, offline, and
// after the page is gone. Server only.
//
// All of it is a stranger's text: what could turn into something in the vault (a link, a tag, a to-do,
// HTML, a plugin's code block) is escaped, and jobs may not read the folder (lib/claude_run.py).
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { fetchPage } from './link-titles.server'
import { renderMarkdown } from './markdown.server'
import { createNote, readNoteFile } from './notes.server'
import { CODE, ROOT, folders } from './paths.server'
import { linkSections } from '#/lib/article-sections'

const httpUrl = (raw: string | null, base: string) => {
  if (!raw) return null
  try {
    const u = new URL(raw, base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null
  } catch {
    return null
  }
}

/** Longest a page may take to read: most take well under a second. */
const PARSE_MS = 10_000

/**
 * A page's article as markdown, or null when there's no article in it. Read in a process of its own
 * (lib/article.mjs), stopped after PARSE_MS: a page made for it (10 KB of nested tags) takes the reader minutes, and
 * here nothing else would be answered meanwhile.
 */
export function articleMarkdown(html: string, pageUrl: string, timeout = PARSE_MS): Promise<string | null> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      ['--max-old-space-size=512', path.join(CODE, 'lib', 'article.mjs'), pageUrl],
      { timeout, killSignal: 'SIGKILL', maxBuffer: 4 << 20, env: { PATH: process.env.PATH } },
      (err, stdout) => {
        if (err) console.error(`read later article: ${new URL(pageUrl).hostname}: ${err.killed ? 'took too long to read' : 'couldn’t be read'}`)
        resolve(err ? null : stdout || null)
      },
    )
    child.stdin?.on('error', () => {}) // it ended before reading it all
    child.stdin?.end(html)
  })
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
  return { url, site: new URL(url).hostname.replace(/^www\./, ''), html: linkSections(renderMarkdown(text, { pictures: true }), url) }
}

const g = globalThis as unknown as { __nochaArticles?: Map<string, Promise<string | null>> }
const inFlight = (g.__nochaArticles ??= new Map())

/** The note holding a saved link's text, if it's there. */
export function articleOf(id: string | null) {
  return id && readNoteFile(id) !== null ? id : null
}

/** The Read later link whose text a note holds (by the note, else by its page's address), and whether it's read. Null: not on the list. */
export function savedOfArticle(id: string, url: string) {
  const r = stmt("SELECT id, done_at FROM saved WHERE kind = 'read' AND (article = ? OR url = ?) ORDER BY article IS ? DESC, id DESC LIMIT 1").get(id, url, id) as
    | { id: number; done_at: number | null }
    | undefined
  return r ? { id: r.id, kind: 'read' as const, done: r.done_at !== null } : null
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
    const text = page && (await articleMarkdown(page.html, page.url))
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
