// The quick switcher's list (components/QuickSwitcher.tsx, ⌘/Ctrl+K): channels, folders, notes and Nocha's
// places, ranked against what's typed. Runs in the page; no server call per key.
import { CHANNELS, DMS, STARRED, sectionOrder } from '#/lib/section-order'
import { channelHref } from '#/lib/channel-link'
import type { CaptureWay } from '#/lib/open-capture'
import { DM_CHANNEL } from '#/lib/dm'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { hasFilters, parseSearch } from '#/lib/search-query'

export type SwitchItem = {
  key: string
  kind: 'channel' | 'folder' | 'note' | 'place' | 'action'
  label: string
  detail?: string // a note's folder, the one a folder is in; a place's hint
  icon?: string // emoji (a channel's, a place's)
  seed?: string // a channel's id, for its avatar tint
  unread?: number
  dm?: boolean // a channel that's a DM with an agent (lib/dm.ts): no #
  href: string // none ('') for an action
  does?: CaptureWay // an action: what it opens
  aliases?: string[] // a note's other names
  also?: string // an action's other names, found as its own is
}

type ChannelLike = { id: string; name: string; icon: string; unread: number; muted: boolean; dm?: { label: string; icon: string } | null }

/** Nocha's own places, as the rail and side panel name them. */
export const PLACES: SwitchItem[] = [
  { key: 'p:/', kind: 'place', label: 'Home', icon: '🏠', href: '/' },
  { key: 'p:today', kind: 'place', label: 'Today', detail: 'Today’s note in the Journal', icon: '📅', href: '/channels/journal#today' },
  { key: 'p:/threads', kind: 'place', label: 'Threads & DMs', icon: '💬', href: '/threads' },
  { key: 'p:/catch-up', kind: 'place', label: 'Catch up', icon: '⚡', href: '/catch-up' },
  { key: 'p:/notes-news', kind: 'place', label: 'New in notes', icon: '📝', href: '/notes-news' },
  { key: 'p:/reminders', kind: 'place', label: 'Reminders', icon: '⏰', href: '/reminders' },
  { key: 'p:/drafts', kind: 'place', label: 'Drafts', icon: '✏️', href: '/drafts' },
  { key: 'p:/folders?show=opened', kind: 'place', label: 'Recent', detail: 'Notes you opened last', icon: '🕘', href: '/folders?show=opened' },
  { key: 'p:/starred', kind: 'place', label: 'Starred', detail: 'Notes and folders you starred', icon: '⭐', href: '/starred' },
  { key: 'p:/tags', kind: 'place', label: 'Tags', icon: '🏷️', href: '/tags' },
  { key: 'p:/folders', kind: 'place', label: 'All notes', detail: 'Every note, by folder', icon: '📁', href: '/folders' },
  { key: 'p:/todo', kind: 'place', label: 'To-do', icon: '✅', href: '/todo' },
  { key: 'p:/later', kind: 'place', label: 'Read later', icon: '📖', href: '/later' },
  { key: 'p:/calendar', kind: 'place', label: 'Calendar', icon: '🗓️', href: '/calendar' },
  { key: 'p:/search', kind: 'place', label: 'Search', icon: '🔍', href: '/search' },
  { key: 'p:/activity', kind: 'place', label: 'Activity', detail: 'What you wrote and did, day by day', icon: '📊', href: '/activity' },
  { key: 'p:/agents', kind: 'place', label: 'Agents', detail: 'Who runs your jobs, and when', icon: '🤖', href: '/agents' },
  { key: 'p:/settings', kind: 'place', label: 'Settings', icon: '⚙️', href: '/settings' },
  { key: 'p:/help', kind: 'place', label: 'Help', detail: 'Every feature, explained', icon: '❓', href: '/help' },
]

/** What it does instead of going somewhere: the +'s two ways in. */
export const ACTIONS: SwitchItem[] = [
  { key: 'a:write', kind: 'action', label: 'Write', detail: 'A note, a task or a question', icon: '➕', href: '', does: 'write', also: 'add' },
  { key: 'a:speak', kind: 'action', label: 'Speak', detail: 'Starts recording', icon: '🎤', href: '', does: 'speak', also: 'voice record dictate' },
]

export const noteHref = (id: string) => '/notes/' + noteSlug(id).split('/').map(encodeURIComponent).join('/')

const folderHref = (path: string) => '/folders/' + noteSlug(path).split('/').map(encodeURIComponent).join('/')

/** Everything the switcher can open. `places`: without Agents when nothing runs jobs. `folders`: not the channels' (lib/find-names.ts plainFolders). */
export function switchItems(channels: ChannelLike[], notes: NoteRef[], places: SwitchItem[] = PLACES, folders: string[] = []): SwitchItem[] {
  return [
    ...channels.map((c) => ({
      key: 'c:' + c.id,
      kind: 'channel' as const,
      label: c.dm?.label ?? c.name,
      icon: c.dm?.icon ?? c.icon,
      ...(c.dm ? { dm: true, detail: 'Direct message' } : {}),
      seed: c.id,
      unread: c.muted ? 0 : c.unread,
      href: channelHref(c.name),
    })),
    ...places,
    ...folders.map((f) => {
      const cut = f.lastIndexOf('/')
      return { key: 'f:' + f, kind: 'folder' as const, label: f.slice(cut + 1), ...(cut > 0 ? { detail: f.slice(0, cut) } : {}), href: folderHref(f) }
    }),
    ...notes.map((n) => ({ key: 'n:' + n.id, kind: 'note' as const, label: n.title, detail: n.folder, href: noteHref(n.id), ...(n.aliases ? { aliases: n.aliases } : {}) })),
  ]
}

// Most names are plain ASCII, with no accents to take off.
// eslint-disable-next-line no-control-regex -- the whole ASCII range, control characters too
const PLAIN = /^[\x00-\x7f]*$/
export const fold = (s: string) => (PLAIN.test(s) ? s.toLowerCase() : s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''))

/**
 * How well `query` matches `text`, higher is better, or null for no match: the whole of it, its
 * start, a word's start, anywhere, then the letters in order ("fbh" → "football-highlights").
 */
export const score = (query: string, text: string) => scoreFolded(foldQuery(query), fold(text))

export const foldQuery = (query: string) => fold(query.trim().replace(/^#/, ''))

/** score, of a query and a text already folded (foldQuery, fold): for a list of thousands of names. */
export function scoreFolded(q: string, t: string): number | null {
  if (!q) return 0
  if (t === q) return 1000
  if (t.startsWith(q)) return 800 - t.length
  const at = t.indexOf(q)
  if (at > 0 && /[^\p{L}\p{N}]/u.test(t[at - 1])) return 600 - at
  if (at > 0) return 400 - at
  // Letters in order; each one at a word's start counts more, gaps count against.
  let i = 0
  let s = 200
  let last = -1
  for (const ch of q) {
    if (/\s/.test(ch)) continue
    const j = t.indexOf(ch, i)
    if (j < 0) return null
    if (j === 0 || /[^\p{L}\p{N}]/u.test(t[j - 1])) s += 5
    if (last >= 0) s -= Math.min(j - last - 1, 10)
    last = j
    i = j + 1
  }
  return s
}

/** How many of the notes opened last show before anything's typed. */
const OPENED_SHOWN = 5

/** The channels and DMs whose name has every word of a search in it, best first (the Search page). None for a search with filters. */
export function channelHits<C extends ChannelLike>(channels: C[], q: string, limit = 5): C[] {
  const query = parseSearch(q.trim().replace(/^#/, ''))
  const words = fold(query.words).split(/[\s-]+/).filter(Boolean)
  if (!words.length || hasFilters(query)) return []
  const nameOf = (c: C) => c.dm?.label ?? c.name
  return channels
    .filter((c) => words.every((w) => fold(nameOf(c)).includes(w)))
    .sort((a, b) => (score(query.words, nameOf(b)) ?? 0) - (score(query.words, nameOf(a)) ?? 0) || nameOf(a).localeCompare(nameOf(b)))
    .slice(0, limit)
}

/** Among names that fit as well: channels first (the switcher is mostly for them), notes last. */
const KIND_ORDER = { channel: 0, place: 1, action: 2, folder: 3, note: 4 }

/** How a name fits what's typed (both folded): it's it, starts with it, has a word that does, has it inside, or only its letters in order. */
const FIT = { place: 6, whole: 5, start: 4, word: 3, inside: 2, folder: 1, letters: 0 }
function fitOf(q: string, t: string): number {
  if (t === q) return FIT.whole
  if (t.startsWith(q)) return FIT.start
  for (let at = t.indexOf(q); at > 0; at = t.indexOf(q, at + 1)) if (/[^\p{L}\p{N}]/u.test(t[at - 1])) return FIT.word
  return t.includes(q) ? FIT.inside : FIT.letters
}

/**
 * The best `limit` items for `query`. Nothing typed: channels with unread posts, the notes opened last
 * (`opened`, by id), the actions, then the places (what you'd jump to without typing).
 *
 * Typed: Nocha's places, then actions, with a word that starts with it; then everything by how its name fits (FIT); then
 * notes only their folder matches. Those that fit as well: by kind, the notes opened last, the best score.
 */
export function rank(items: SwitchItem[], query: string, limit = 12, opened: string[] = []): SwitchItem[] {
  if (!query.trim()) {
    const unread = items.filter((i) => i.kind === 'channel' && (i.unread ?? 0) > 0)
    const byKey = new Map(items.map((i) => [i.key, i]))
    const notes = opened.flatMap((id) => byKey.get('n:' + id) ?? []).slice(0, OPENED_SHOWN)
    return [...unread.slice(0, limit), ...notes, ...items.filter((i) => i.kind === 'action'), ...items.filter((i) => i.kind === 'place').slice(0, Math.max(0, limit - unread.length))]
  }
  const q = foldQuery(query)
  const place = new Map(opened.map((id, i) => ['n:' + id, i]))
  const scored: { item: SwitchItem; fit: number; at: number; s: number }[] = []
  for (const item of items) {
    const label = fold(item.also ? `${item.label} ${item.also}` : item.label)
    const at = place.get(item.key) ?? opened.length
    const s = scoreFolded(q, label) ?? -1
    let fit = s < 0 ? -1 : fitOf(q, label)
    if ((item.kind === 'place' || item.kind === 'action') && fit >= FIT.word) fit = FIT.place
    // An action by a word of its own only, not by letters here and there.
    if (item.kind === 'action' && fit < FIT.place) continue
    // Found by an alias that fits better than its name: the row says which.
    let alias: { name: string; fit: number; s: number } | undefined
    for (const name of item.aliases ?? []) {
      const t = fold(name)
      const f = t.includes(q) ? fitOf(q, t) : -1
      if (f > Math.max(fit, FIT.letters, alias?.fit ?? -1)) alias = { name, fit: f, s: scoreFolded(q, t) ?? 0 }
    }
    if (alias) {
      scored.push({ item: { ...item, detail: [`Alias: ${alias.name}`, item.detail].filter(Boolean).join(' · ') }, fit: alias.fit, at, s: alias.s })
      continue
    }
    if (fit > FIT.letters) {
      scored.push({ item, fit, at, s })
      continue
    }
    // Not in its name: a note may be found by its folder ("football/train").
    const path = item.kind === 'note' && item.detail ? `${fold(item.detail)}/${label}` : ''
    const inPath = path ? (scoreFolded(q, path) ?? -1) : -1
    if (inPath >= 0 && path.includes(q)) scored.push({ item, fit: FIT.folder, at, s: inPath })
    else if (Math.max(s, inPath) >= 0) scored.push({ item, fit: FIT.letters, at, s: Math.max(s, inPath - 50) })
  }
  scored.sort(
    (a, b) =>
      b.fit - a.fit ||
      // Letters here and there: how close together they are says more than the kind.
      (a.fit === FIT.letters ? b.s - a.s : 0) ||
      KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] ||
      a.at - b.at ||
      b.s - a.s ||
      a.item.label.localeCompare(b.item.label),
  )
  return scored.slice(0, limit).map((x) => x.item)
}

/**
 * The channel after (dir 1) or before (dir -1) the one open, in the side panel's order, wrapping
 * round; `unreadOnly`: only channels with unread posts (muted ones left out). Null when none.
 */
export function stepChannel<C extends ChannelLike>(order: C[], current: string | null, dir: 1 | -1, unreadOnly = false): C | null {
  const pool = unreadOnly ? order.filter((c) => !c.muted && c.unread > 0 && c.name !== current) : order
  if (!pool.length) return null
  const at = order.findIndex((c) => c.name === current)
  if (at < 0) return dir === 1 ? pool[0] : pool[pool.length - 1]
  for (let k = 1; k <= order.length; k++) {
    const c = order[(at + dir * k + order.length * k) % order.length]
    if (pool.includes(c)) return c
  }
  return null
}

type Refs = { kind: string; ref: string }[]

type Dm = { id: string; dm?: { label: string } | null }
/** DM agents, as the side panel lists them: the default agent's first, then by name. */
export const byDm = (a: Dm, b: Dm) =>
  Number(b.id === DM_CHANNEL) - Number(a.id === DM_CHANNEL) || (a.dm?.label ?? '').localeCompare(b.dm?.label ?? '')

/** The side panel's channels from the top: section by section, in `order` (lib/section-order.ts). */
export function panelOrder<C extends Dm & { starred: boolean }>(channels: C[], stars: Refs, sections: { id: number; items: Refs }[] = [], order: number[] = []): C[] {
  const byId = new Map(channels.map((c) => [c.id, c]))
  const found = (refs: Refs) => refs.flatMap((s) => (s.kind === 'channel' ? (byId.get(s.ref) ?? []) : []))
  // A channel is in one place only: a section of mine, or else Starred, or else Channels. A DM is in all of its own: its first counts.
  const mine = new Set(sections.flatMap((s) => found(s.items)))
  const starred = found(stars).filter((c) => c.dm || !mine.has(c))
  const rest = channels.filter((c) => !mine.has(c) && !starred.includes(c))
  const lists = new Map<number, C[]>([
    ...sections.map((s) => [s.id, found(s.items)] as const),
    [STARRED, starred],
    [CHANNELS, rest.filter((c) => !c.dm)],
    [DMS, channels.filter((c) => c.dm).sort(byDm)],
  ])
  return [...new Set(sectionOrder(order, sections.map((s) => s.id)).flatMap((id) => lists.get(id) ?? []))]
}

/** The channels with a number (⌃⌘ or Ctrl+Alt with 1 to 9): the side panel's first nine from the top, under the Journal, which has a letter. */
export const numbered = <C extends Dm & { starred: boolean }>(...panel: Parameters<typeof panelOrder<C>>): C[] =>
  panelOrder(...panel).filter((c) => c.id !== 'daily').slice(0, 9)
