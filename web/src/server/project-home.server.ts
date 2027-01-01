import { shortWhen } from '#/lib/dates'
import { splitFrontmatter } from '#/lib/tags'
import type { ProjectLink } from '#/lib/projects'
import { stmt } from './db.server'
import { preview, renderMarkdown } from './markdown.server'
import { readNoteFile, refresh } from './notes.server'
import { postTitle } from './post-title.server'
import { projectAgent, projectLinks, projectProblems } from './projects.server'
import { allTodos, dueDayOf, fieldsOf } from './todos.server'

/** One result per visible conversation. Search includes earlier replies, even in old threads. */
function conversations(project: ProjectLink, jobs: string[], query: string, limit: number) {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? []
  if (query.trim() && !words.length) return { rows: [], more: false }
  const matches = words.map((w) => '"' + w + '"*').join(' ')
  const rows = stmt(`
    WITH threads AS (
    SELECT p.id, c.name AS channel, p.body, COUNT(t.id) AS replies, COALESCE(MAX(t.created_at), p.created_at) AS at, MAX(t.id) AS lastId
    FROM messages p JOIN channels c ON c.id = p.channel_id
    LEFT JOIN messages t ON t.thread_id = p.id AND t.hidden_at IS NULL
    WHERE p.thread_id IS NULL AND p.hidden_at IS NULL
      AND (p.channel_id = ? OR (p.author IN (SELECT value FROM json_each(?)) AND t.id IS NOT NULL))
      AND (? = '' OR p.id IN (
        SELECT COALESCE(m.thread_id, m.id) FROM messages_fts f JOIN messages m ON m.id = f.rowid
        WHERE messages_fts MATCH ? AND m.hidden_at IS NULL))
    GROUP BY p.id ORDER BY at DESC, p.id DESC LIMIT ?)
    SELECT threads.*, last.body AS last FROM threads LEFT JOIN messages last ON last.id = threads.lastId
    ORDER BY threads.at DESC, threads.id DESC`)
    .all(project.channel, JSON.stringify(jobs), matches, matches, limit + 1) as {
      id: number; channel: string; body: string; replies: number; at: number; last: string | null
    }[]
  return {
    more: rows.length > limit,
    rows: rows.slice(0, limit).map((r) => ({
      id: r.id, channel: r.channel, title: postTitle(r.body) || 'Conversation', when: shortWhen(r.at),
      replies: r.replies, last: r.last ? preview(r.last) : '',
    })),
  }
}

/** What its jobs posted last, answered or not. */
function jobPosts(jobs: string[]) {
  const rows = stmt(`
    SELECT p.id, c.name AS channel, p.author AS job, p.body, p.created_at AS at FROM messages p JOIN channels c ON c.id = p.channel_id
    WHERE p.thread_id IS NULL AND p.hidden_at IS NULL AND p.author IN (SELECT value FROM json_each(?))
    ORDER BY p.created_at DESC, p.id DESC LIMIT 10`)
    .all(JSON.stringify(jobs)) as { id: number; channel: string; job: string; body: string; at: number }[]
  return rows.map((r) => ({ id: r.id, channel: r.channel, title: postTitle(r.body) || r.job, when: shortWhen(r.at), last: preview(r.body) }))
}

export async function projectHome(id: number, query = '', limit = 50) {
  const project = projectLinks().find((p) => p.id === id)
  if (!project) return null
  const info = await projectAgent(project).catch(() => null)
  const inside = (note: string) => note.startsWith(project.folder + '/')
  const index = refresh()
  const notes = [...index.values()].filter((e) => inside(e.id)).sort((a, b) => b.mtime - a.mtime)
    .map((e) => ({ id: e.id, title: e.title, when: shortWhen(e.mtime), excerpt: e.excerpt }))
  const todos = allTodos().filter((t) => !t.done && inside(t.noteId))
    .map((t) => ({ noteId: t.noteId, line: t.line, raw: t.raw, text: fieldsOf(t).text, due: dueDayOf(t) }))
    .sort((a, b) => (a.due ?? 'z').localeCompare(b.due ?? 'z') || a.noteId.localeCompare(b.noteId) || a.line - b.line)
  const body = index.has(project.overview) ? readNoteFile(project.overview) : null
  const overview = body === null ? null : renderMarkdown(splitFrontmatter(body).content.slice(0, 10000))
  return {
    project, notes, todos, overview, problems: projectProblems(project),
    conversations: conversations(project, info?.agent.jobs ?? [], query, limit),
    posts: jobPosts(info?.agent.jobs ?? []),
    settings: info?.settings ?? null, access: info?.agent.dm ?? null,
  }
}
