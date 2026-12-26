// "g" then a letter: straight to a place, as Gmail's and GitHub's. Only outside a text box, so
// typing a "g" is never taken (components/QuickSwitcher.tsx listens; Help lists them).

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

/** How long after the "g" the second key still counts. */
export const GO_WINDOW_MS = 1500

/** Where "g" then `key` goes; null for a key that isn't one (or Agents with no runner). */
export function goTarget(key: string, runner: boolean): string | null {
  const hit = GO_KEYS.find((g) => g.key === key.toLowerCase() && (runner || !g.runner))
  return hit?.to ?? null
}
