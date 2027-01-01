import { spaceFetch, spaceKey } from '#/lib/space'
// Every request for data and every change the page sends to Nocha goes through here (start.ts): when I last changed
// something, and when the service worker last answered with a kept copy (public/sw.js), for lib/saved-pages.ts to tell
// whether a copy may be behind. Browser only (the server calls its functions directly).

const CHANGED = spaceKey('nocha-changed-at')
let changed = 0
let copyAnswered = 0

/** When this device last changed something in Nocha (ms), in any tab, also before the app was opened again. */
export function changedAt() {
  try {
    return Math.max(changed, Number(localStorage.getItem(CHANGED)) || 0)
  } catch {
    return changed
  }
}

/** When the service worker last answered with a kept copy (ms). */
export const copyAnsweredAt = () => copyAnswered

function change() {
  changed = Date.now()
  try {
    localStorage.setItem(CHANGED, String(changed))
  } catch {}
}

const send = async (...args: Parameters<typeof fetch>) => {
  const res = await spaceFetch(...args)
  if (/\bcopy\b/.test(res.headers.get('server-timing') ?? '')) copyAnswered = Date.now()
  return res
}

export async function serverFetch(...args: Parameters<typeof fetch>): Promise<Response> {
  const [url, init] = args
  const method = init?.method ?? (url instanceof Request ? url.method : 'GET')
  if (method.toUpperCase() === 'GET') return send(...args)
  // Both ends: a page asked for meanwhile may have been read before the change.
  change()
  try {
    return await send(...args)
  } finally {
    change()
  }
}

/** For what a page sends by itself, being opened or read (`markOpened({ data, fetch: aside })`): not a change of mine. */
export const aside: typeof serverFetch = send
