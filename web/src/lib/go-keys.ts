// ⌘/Ctrl+G, then a letter: straight to a place, from a text box too. Not a bare "g": letters typed on
// a page start in its box (hooks/use-type-to-start.ts). components/QuickSwitcher.tsx listens; Help lists them.

export type GoKey = { key: string; name: string; to: string; runner?: true }

export const GO_KEYS: GoKey[] = [
  { key: 'h', name: 'Home', to: '/' },
  { key: 'c', name: 'Calendar', to: '/calendar' },
  { key: 't', name: 'To-do', to: '/todo' },
  { key: 'l', name: 'Read later', to: '/later' },
  { key: 's', name: 'Search', to: '/search' },
  { key: 'n', name: 'Notifications', to: '/notifications' },
  { key: 'r', name: 'Recent notes', to: '/recent' },
  { key: 'f', name: 'All notes', to: '/folders' },
  { key: 'a', name: 'Agents', to: '/agents', runner: true },
  { key: ',', name: 'Settings', to: '/settings' },
  { key: '?', name: 'Help', to: '/help' },
]

/** How long the second key still counts, from ⌘/Ctrl+G and again from letting go of it. */
export const GO_WINDOW_MS = 3000

/** Where ⌘/Ctrl+G then `key` goes; null for a key that isn't one (or Agents with no runner). */
export function goTarget(key: string, runner: boolean): string | null {
  const hit = GO_KEYS.find((g) => g.key === key.toLowerCase() && (runner || !g.runner))
  return hit?.to ?? null
}

/** A place's letter, for its link's `data-go`: where components/KeyHints.tsx shows it. */
export const goKey = (to: string) => GO_KEYS.find((g) => g.to === to)?.key

/** Calendar's own keys (routes/calendar listens), for the hints and Help. */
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
