// Signed out (a device outside the tailnet whose session ended or was removed: server/auth.server.ts):
// Nocha answers 401 with this body and X-Nocha-Signed-Out (src/start.ts), and the page goes to /login.

export const SIGNED_OUT = 'NOCHA_SIGNED_OUT'

/** Watches every request the page makes: one answered "signed out" sends the page to /login, then back here. */
export function redirectWhenSignedOut() {
  if (typeof window === 'undefined' || (window as { __nochaSignedOut?: boolean }).__nochaSignedOut) return
  ;(window as { __nochaSignedOut?: boolean }).__nochaSignedOut = true
  const fetch0 = window.fetch.bind(window)
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await fetch0(...args)
    if (res.status === 401 && res.headers.get('x-nocha-signed-out') === '1') {
      const next = location.pathname + location.search
      // What's after the # stays there: the sign-in page takes it back (server/auth-pages.server.ts).
      location.assign(`/login?next=${encodeURIComponent(next)}${location.hash}`)
    }
    return res
  }
}
