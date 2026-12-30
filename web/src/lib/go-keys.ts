// ⌃⌘ (Mac) or Ctrl+Alt (Windows, Linux) with a letter: straight to a place (hooks/use-go-keys.ts); Help
// lists them. Not D, F, Q (macOS: look up, full screen, lock), nor T, L (Linux: a terminal, lock).

export type GoKey = { key: string; name: string; to: string; runner?: true }

export const GO_KEYS: GoKey[] = [
  { key: 'h', name: 'Home', to: '/' },
  { key: 'c', name: 'Calendar', to: '/calendar' },
  { key: 'o', name: 'To-do', to: '/todo' },
  { key: 'b', name: 'Read later', to: '/later' },
  { key: 's', name: 'Search', to: '/search' },
  { key: 'j', name: 'Journal', to: '/channels/journal' },
  { key: 'u', name: 'Catch up', to: '/catch-up' },
  { key: 'w', name: 'New in notes', to: '/notes-news' },
  { key: 'm', name: 'Threads & DMs', to: '/threads' },
  { key: 'p', name: 'Drafts', to: '/drafts' },
  { key: 'n', name: 'Reminders', to: '/reminders' },
  { key: 'r', name: 'Recent notes', to: '/folders?show=opened' },
  { key: 'v', name: 'Starred', to: '/starred' },
  { key: 'e', name: 'All notes', to: '/folders' },
  { key: 'g', name: 'Tags', to: '/tags' },
  { key: 'a', name: 'Agents', to: '/agents', runner: true },
  { key: ',', name: 'Settings', to: '/settings' },
  { key: '?', name: 'Help', to: '/help' },
]

/** With the same two held: starts recording, or stops and saves (the side panel's + does it). Only with voice set up. */
export const SPEAK_KEY = 'k'

/** Where `key` goes; null for one that isn't a place's (or Agents with no runner). "/" is "?" without its Shift. */
export function goTarget(key: string, runner: boolean): string | null {
  const k = key === '/' ? '?' : key.toLowerCase()
  const hit = GO_KEYS.find((g) => g.key === k && (runner || !g.runner))
  return hit?.to ?? null
}

/** A place's letter, for its link's `data-go`: where components/KeyHints.tsx shows it. */
export const goKey = (to: string) => GO_KEYS.find((g) => g.to === to)?.key

/** Calendar's own keys (routes/calendar listens), for Help. */
export const CALENDAR_KEYS: [key: string, what: string][] = [
  ['D', 'day'],
  ['X', '4 days'],
  ['W', 'week'],
  ['M', 'month'],
  ['A', 'agenda'],
  ['T', 'today'],
  ['C', 'new'],
  ['G', 'go to a date'],
  ['J / K', 'next and previous'],
]
