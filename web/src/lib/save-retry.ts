// A save that found Nocha not answering is tried again until it gets through. Waiting to hear that
// Nocha is back (lib/offline.ts onReachable) isn't enough: a save that fails by itself, as during a
// restart, never marks the page offline, so nothing would say it's back.

export const SAVE_RETRY_MS = 5000

/** For an effect on the editor's status: one try later while it's 'offline'. Returns the cancel. */
export function retryWhileOffline(status: string, save: () => void) {
  if (status !== 'offline') return
  const t = setTimeout(save, SAVE_RETRY_MS)
  return () => clearTimeout(t)
}
