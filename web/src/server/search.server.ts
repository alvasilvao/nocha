// Search over messages (routes/search.tsx, through functions/messages.ts searchMessages). Server only.
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { shortWhen } from './message-view.server'
import { escapeHtml } from '#/lib/html'
import { hasFilters, parseSearch } from '#/lib/search-query'
import type { Has } from '#/lib/search-query'

export type SearchHit = {
  id: number
  channel: { id: string; name: string; icon: string }
  authorName: string
  when: string
  snippet: string // HTML: escaped text with <mark> around matches
}

/**
 * Messages matching every word of the query (each word also as a prefix: "foot" finds
 * "football"), best match first, narrowed by its filters (lib/search-query.ts: in:, from:, before:,
 * after:, on:, has:). Filters alone list the newest matching posts. Query text is never passed to
 * FTS5 as syntax.
 */
export function searchPosts(q: string): SearchHit[] {
  const query = parseSearch(q)
  const words = query.words.match(/[\p{L}\p{N}]+/gu) ?? []
  if (!words.length && !hasFilters(query)) return []
  syncFeeds()
  const where = ['m.thread_id IS NULL', 'm.hidden_at IS NULL']
  const args: (string | number)[] = []
  if (words.length) {
    where.push('messages_fts MATCH ?')
    args.push(words.map((w) => `"${w}"*`).join(' '))
  }
  if (query.in !== undefined) {
    where.push('(c.name = ? COLLATE NOCASE OR c.id = ? COLLATE NOCASE)')
    args.push(query.in, query.in)
  }
  if (query.from !== undefined) {
    where.push('(m.author = ? COLLATE NOCASE OR m.author_name = ? COLLATE NOCASE OR c.label = ? COLLATE NOCASE)')
    args.push(query.from, query.from, query.from)
  }
  if (query.after !== undefined) {
    where.push('m.created_at >= ?')
    args.push(query.after)
  }
  if (query.before !== undefined) {
    where.push('m.created_at < ?')
    args.push(query.before)
  }
  for (const h of query.has) where.push(HAS_SQL[h])
  const rows = stmt(
      `SELECT m.id, m.author_name, m.created_at, m.body, c.id AS channel_id, c.name AS channel_name, c.icon AS channel_icon,
         ${words.length ? "snippet(messages_fts, 0, char(1), char(2), '…', 16)" : 'NULL'} AS snip
       FROM ${words.length ? 'messages_fts f JOIN messages m ON m.id = f.rowid' : 'messages m'}
       JOIN channels c ON c.id = m.channel_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${words.length ? 'bm25(messages_fts), ' : ''}m.id DESC
       LIMIT 50`,
    )
    .all(...args) as {
    id: number
    author_name: string
    created_at: number
    body: string
    channel_id: string
    channel_name: string
    channel_icon: string
    snip: string | null
  }[]
  return rows.map((r) => ({
    id: r.id,
    channel: { id: r.channel_id, name: r.channel_name, icon: r.channel_icon },
    authorName: r.author_name,
    when: shortWhen(r.created_at),
    // The snippet is raw markdown: drop the syntax, keep the words, mark the matches. Filters alone
    // (no words): the post's opening.
    snippet: escapeHtml(
      (r.snip ?? r.body.slice(0, 300))
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/[#*_`>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
      .replaceAll('\u0001', '<mark>')
      .replaceAll('\u0002', '</mark>'),
  }))
}

/** SQL: post `m` shows an image kept in the vault, `![[photo.png]]`. */
const IMAGE_EMBED_SQL =
  '(' + ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'heic'].map((x) => `m.body LIKE '%![[%.${x}]]%'`).join(' OR ') + ')'

/** SQL for each has: filter, on post `m`. */
const HAS_SQL: Record<Has, string> = {
  link: "(m.body LIKE '%http://%' OR m.body LIKE '%https://%')",
  image: `(m.body LIKE '%![%](%' OR ${IMAGE_EMBED_SQL})`,
  reaction: 'EXISTS (SELECT 1 FROM reactions x WHERE x.message_id = m.id)',
  thread: 'EXISTS (SELECT 1 FROM messages x WHERE x.thread_id = m.id AND x.hidden_at IS NULL)',
  reminder: 'EXISTS (SELECT 1 FROM reminders x WHERE x.message_id = m.id)',
}
