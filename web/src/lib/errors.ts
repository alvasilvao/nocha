import { SIGNED_OUT } from '#/lib/signed-out'

/**
 * Whether this failure is Nocha not answering (offline, or restarting after a deploy) rather than
 * something going wrong in it: a request that never got an answer, the service worker's
 * NOCHA_UNAVAILABLE (public/sw.js), or what a 502 from tailscale serve turns into on the page
 * ("Invariant failed": no content type; or the proxy's own page).
 */
export function isUnavailable(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  const m = e.message
  if (m.startsWith('NOCHA_UNAVAILABLE')) return true
  if (e instanceof TypeError && /failed to fetch|load failed|networkerror|network request failed/i.test(m)) return true
  return /^Invariant failed$|^\s*<(!doctype|html)|^(502 )?bad gateway|^(503 )?service unavailable/i.test(m)
}

/** Nocha answered that this device is signed out (lib/signed-out.ts): the page goes to /login, and what waits is sent after. */
export const isSignedOut = (e: unknown) => e instanceof Error && e.message.startsWith(SIGNED_OUT)

export const UNAVAILABLE_TEXT = 'Nocha can’t be reached right now (offline, or restarting)'

/**
 * What went wrong, as text for a toast, a log or an answer: an Error's message, else the thing itself.
 * Nocha not answering reads as that, not as the raw "Failed to fetch" or a proxy's page.
 */
export const errorText = (e: unknown) =>
  isUnavailable(e) ? UNAVAILABLE_TEXT : e instanceof Error ? e.message : String(e ?? 'Unknown error')
