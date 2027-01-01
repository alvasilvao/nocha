// The two pages someone outside sees before they're in: /login (sign in with a passkey) and /pair (add
// this device with a pairing link). Plain pages of their own, not the app: the app's data isn't
// theirs to load yet. They wear its look, though: its stylesheet, icon and palette (all open before
// signing in: request-checks.server.ts), a card on the side panel's colour, as the app's pane.
// Their script is /api/auth/client.js (the CSP allows scripts from Nocha only).
// Server only.
import appCss from '../styles.css?url'
import { buttonVariants } from '#/components/ui/button'
import { iconUrl } from '#/lib/icon-version'
import { MARK_BOX, MARK_SHAPES } from '#/lib/nocha-mark'
import { cn } from '#/lib/utils'
import { readSettings } from './settings.server'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// Taller than the app's own buttons: the page's one action, for a finger.
const button = cn(buttonVariants({ size: 'lg' }), 'h-11 w-full text-base')
const lead = 'mt-1.5 text-[15px] text-muted-foreground'
const aside = 'mt-6 border-t pt-4 text-sm text-muted-foreground'
const code = (s: string) => `<code class="rounded bg-muted px-1 py-0.5 text-[0.9em] whitespace-nowrap text-foreground">${s}</code>`
const h1 = (s: string) => `<h1 class="text-xl font-title">${s}</h1>`

/** What went wrong, under the button (client.js fills it in; every page has one). */
const ERROR = `<p id="error" role="alert" class="text-sm text-destructive not-empty:mt-3"></p>`

/** lucide's fingerprint, as the app's icons (these pages have no React). */
const FINGERPRINT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true">${[
  'M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4',
  'M14 13.12c0 2.38 0 6.38-1 8.88',
  'M17.29 21.02c.12-.6.43-2.3.5-3.02',
  'M2 12a10 10 0 0 1 18-6',
  'M2 16h.01',
  'M21.8 16c.2-2 .131-5.354 0-6',
  'M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2',
  'M8.65 22c.21-.66.45-1.32.57-2',
  'M9 6.8a6 6 0 0 1 9 5.2v2',
]
  .map((d) => `<path d="${d}"/>`)
  .join('')}</svg>`

function page(title: string, body: string) {
  const { style, palette, mode } = readSettings()
  const icon = iconUrl(`/icons/icon-${palette}.svg`)
  return `<!doctype html>
<html lang="en" data-style="${style}" data-palette="${palette}" data-mode="${mode}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Nocha</title>
<link rel="stylesheet" href="${appCss}">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/svg+xml" href="${icon}">
<link rel="apple-touch-icon" href="${iconUrl(`/icons/apple-touch-${palette}.png`)}">
</head>
<body class="bg-sidebar">
<div class="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
<div class="sidebar-scope logo-name text-2xl">
<svg viewBox="${MARK_BOX}" aria-hidden="true">${MARK_SHAPES}</svg>
Nocha
</div>
<main class="w-full max-w-sm rounded-lg bg-background p-6 shadow-lg shadow-black/20">
${body}
</main>
</div>
<script src="/api/auth/client.js" defer></script>
</body>
</html>`
}

const html = (s: string, status = 200) =>
  new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })

/** Only a path on Nocha, so a link can't send someone elsewhere after signing in. Read as a browser would
 * (it drops tabs and line breaks, takes \\ for /), and what it read is what's given back. */
export function safeNext(next: string | null) {
  if (!next?.startsWith('/')) return '/'
  try {
    const here = 'https://nocha.invalid'
    const u = new URL(next, here)
    // "/.//elsewhere" is on Nocha, but its path alone, "//elsewhere", wouldn't be.
    return u.origin === here && !u.pathname.startsWith('//') ? u.pathname + u.search + u.hash : '/'
  } catch {
    return '/'
  }
}

export function loginPage(next: string | null) {
  return html(
    page(
      'Sign in',
      `${h1('Sign in')}
<p class="${lead}">Use your Nocha passkey: Face ID, a fingerprint or the device’s code.</p>
<button type="button" id="login" data-next="${esc(safeNext(next))}" class="${button} mt-5">${FINGERPRINT}Sign in with a passkey</button>
${ERROR}
<div class="${aside}">
<p class="font-bold text-foreground">No passkey on this device?</p>
<p class="mt-1">Use your phone’s: tap the button, choose to use a phone, and scan the code with one that has your Nocha passkey. Bluetooth has to be on, on both.</p>
<p class="mt-4 font-bold text-foreground">A new device?</p>
<p class="mt-1">Add it from one that’s signed in (Settings → Phone &amp; devices), or on the computer Nocha runs on: ${code('bin/nocha pair')}</p>
</div>`,
    ),
  )
}

export function pairPage(pairCode: string, valid: boolean, name: string) {
  if (!valid)
    return html(
      page(
        'Add this device',
        `${h1('This link has expired')}
<p class="${lead}">A pairing link works once, for 10 minutes. Make a new one on a device that’s signed in (Settings → Phone &amp; devices), or on the computer Nocha runs on: ${code('bin/nocha pair')}</p>
<a href="/login" class="${button} mt-5">Sign in instead</a>
${ERROR}`,
      ),
      410,
    )
  return html(
    page(
      'Add this device',
      `<div id="ask">
${h1('Add this device')}
<p class="${lead}">It gets a passkey for Nocha: from now on you sign in with Face ID, a fingerprint or the device’s code. Nothing to remember.</p>
<label for="name" class="mt-5 block text-sm font-bold">This device’s name</label>
<input id="name" maxlength="60" value="${esc(name)}" autocomplete="off" class="mt-1.5 h-11 w-full rounded-md border bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50">
<button type="button" id="pair" data-code="${esc(pairCode)}" class="${button} mt-4">${FINGERPRINT}Make a passkey</button>
${ERROR}
<div class="${aside}">
<p class="font-bold text-foreground">Can’t make one here?</p>
<p class="mt-1">If your phone has a Nocha passkey, <a href="/login" class="text-foreground underline underline-offset-2">sign in with your phone</a> instead: this device doesn’t need its own.</p>
</div>
</div>
<div id="have" hidden>
${h1('Your passkey is already here')}
<p class="${lead}">This device has it from another of yours (iCloud Keychain or Google shares them). Sign in with it, and this device is added.</p>
<button type="button" id="use" class="${button} mt-5">${FINGERPRINT}Sign in with it</button>
<p id="use-error" role="alert" class="text-sm text-destructive not-empty:mt-3"></p>
</div>
<div id="done" hidden>
${h1('This device is in')}
<p class="${lead}">Next time, sign in with its passkey.</p>
<a href="/" class="${button} mt-5">Open Nocha</a>
</div>`,
    ),
  )
}

/** The pages' script: the WebAuthn calls, with the conversions older browsers need (no toJSON yet). */
export const CLIENT_JS = `(() => {
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '')
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
  const err = document.getElementById('error')
  const say = (t) => { err.textContent = t || '' }
  const app = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), credentials: 'same-origin' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || ('Nocha said ' + r.status))
    return j
  }
  // Browsers say NotAllowedError for a cancel, a timeout and often no passkey here alike: the way out is said too.
  const why = (e) => {
    if (e && e.name === 'NotAllowedError') return 'That didn’t go through: it was cancelled, timed out, or there’s no passkey to use here. Try again, or use your phone’s passkey.'
    if (e && (e.name === 'NotSupportedError' || e.name === 'ConstraintError')) return 'This device can’t keep a passkey as it is. Set a screen lock (a code or fingerprint) and try again, or use your phone’s passkey.'
    return (e && e.message) || String(e)
  }
  if (!window.PublicKeyCredential) say('This browser can’t use passkeys. Try Safari or Chrome, up to date.')

  const signIn = async (who) => {
    const o = await post('/api/auth/login-options')
    const cred = await navigator.credentials.get({ publicKey: {
      ...o,
      challenge: bytes(o.challenge),
      allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: bytes(c.id) })),
    } })
    const r = cred.response
    await post('/api/auth/login', { ...who, response: {
      id: cred.id, rawId: b64(cred.rawId), type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment || undefined,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: { clientDataJSON: b64(r.clientDataJSON), authenticatorData: b64(r.authenticatorData), signature: b64(r.signature),
                  userHandle: r.userHandle ? b64(r.userHandle) : undefined },
    } })
  }

  const pair = document.getElementById('pair')
  if (pair) pair.addEventListener('click', async () => {
    say(''); pair.disabled = true
    try {
      const code = pair.dataset.code
      const o = await post('/api/auth/register-options', { code })
      const cred = await navigator.credentials.create({ publicKey: {
        ...o,
        challenge: bytes(o.challenge),
        user: { ...o.user, id: bytes(o.user.id) },
        excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: bytes(c.id) })),
      } })
      const r = cred.response
      await post('/api/auth/register', { code, name: document.getElementById('name').value, response: {
        id: cred.id, rawId: b64(cred.rawId), type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: cred.getClientExtensionResults(),
        response: { clientDataJSON: b64(r.clientDataJSON), attestationObject: b64(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] },
      } })
      show('done').querySelector('a').focus()
    } catch (e) {
      pair.disabled = false
      // The passkey is on this device already: synced from another one. Signing in with it adds the device
      // (from a tap of its own: Safari asks for one each time).
      if (e && e.name === 'InvalidStateError') show('have').querySelector('button').focus()
      else say(why(e))
    }
  })
  const show = (id) => {
    for (const s of ['ask', 'have', 'done']) document.getElementById(s).hidden = s !== id
    return document.getElementById(id)
  }
  const use = document.getElementById('use')
  if (use) use.addEventListener('click', async () => {
    const oops = document.getElementById('use-error')
    oops.textContent = ''; use.disabled = true
    try {
      await signIn({ code: pair.dataset.code, name: document.getElementById('name').value })
      show('done').querySelector('a').focus()
    } catch (e) { oops.textContent = why(e); use.disabled = false }
  })

  const login = document.getElementById('login')
  // Only a device that isn't signed in gets this page: it signed out, was removed, or its sign-in ran out.
  // What the service worker kept of Nocha to read offline (public/sw.js) goes; changes not sent yet stay.
  if (login && window.caches) caches.keys().then(keys => {
    for (const k of keys) if (/^nocha-(data|pages|pictures|files)-v1/.test(k)) caches.delete(k)
  }).catch(() => {})
  // And the page's own copies (lib/saved-pages.ts).
  if (login && window.indexedDB) for (const k of ['nocha-saved-pages', 'nocha-saved-times', 'nocha-saved-cards']) indexedDB.deleteDatabase(k)
  if (login && window.indexedDB?.databases) indexedDB.databases().then(dbs => {
    for (const { name } of dbs) if (name && /^[a-f0-9]{32}:nocha-saved-/.test(name)) indexedDB.deleteDatabase(name)
  }).catch(() => {})
  if (login) login.addEventListener('click', async () => {
    say(''); login.disabled = true
    try {
      await signIn({ app })
      // What was after the # (text shared to Nocha: routes/share.tsx) came along to this page's address.
      const next = login.dataset.next || '/'
      location.replace(next.includes('#') ? next : next + location.hash)
    } catch (e) { say(why(e)); login.disabled = false }
  })
})()
`
