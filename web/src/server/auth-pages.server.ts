// The two pages someone outside sees before they're in: /login (sign in with a passkey) and /pair (add
// this device with a pairing link). Plain pages of their own, not the app: the app's data isn't
// theirs to load yet. Their script is /api/auth/client.js (the CSP allows scripts from Nocha only).
// Server only.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(title: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Nocha</title>
<link rel="manifest" href="/manifest.webmanifest">
<style>
  :root { color-scheme: light dark; --bg: #f8f8f7; --fg: #1d1c1d; --mute: #616061; --line: #dddddd; --card: #fff; --accent: #4a154b; --on-accent: #fff; --bad: #b3261e }
  @media (prefers-color-scheme: dark) { :root { --bg: #1a1d21; --fg: #e8e8e8; --mute: #a8a8a8; --line: #35373b; --card: #222529; --accent: #c99ad0; --on-accent: #1a1d21; --bad: #f2b8b5 } }
  * { box-sizing: border-box }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--fg);
         font: 16px/1.5 "Noto Sans Variable", system-ui, -apple-system, "Segoe UI", sans-serif }
  main { width: 100%; max-width: 380px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 28px 24px }
  h1 { font-size: 1.3rem; margin: 0 0 6px }
  p { margin: 0 0 14px; color: var(--mute); font-size: 0.95rem }
  label { display: block; font-size: 0.85rem; font-weight: 600; margin: 4px 0 6px }
  input { width: 100%; font: inherit; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); margin-bottom: 14px }
  button, a.button { display: block; width: 100%; font: inherit; font-weight: 600; padding: 12px; border: 0; border-radius: 8px; background: var(--accent);
           color: var(--on-accent); cursor: pointer; text-align: center; text-decoration: none }
  button:disabled { opacity: 0.6; cursor: default }
  #error { color: var(--bad); margin-top: 14px; font-size: 0.9rem; min-height: 1em }
  code { font-size: 0.85em }
  .mark { font-weight: 700; letter-spacing: -0.01em; color: var(--accent); margin-bottom: 14px }
</style>
</head>
<body>
<main>
<div class="mark">Nocha</div>
${body}
<p id="error" role="alert"></p>
</main>
<script src="/api/auth/client.js" defer></script>
</body>
</html>`
}

const html = (s: string, status = 200) =>
  new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })

/** Only a path on Nocha, so a link can't send someone elsewhere after signing in. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/'
}

export function loginPage(next: string | null) {
  return html(
    page(
      'Sign in',
      `<h1>Sign in</h1>
<p>Use the passkey you made when you added this device (Face ID, a fingerprint or the device’s code).</p>
<button id="login" data-next="${esc(safeNext(next))}">Sign in with a passkey</button>
<p style="margin-top:18px">A new device? Add it from one that’s signed in (Settings → Phone &amp; devices), or on the computer Nocha runs on:
<code>bin/nocha pair</code>.</p>`,
    ),
  )
}

export function pairPage(code: string, valid: boolean, name: string) {
  if (!valid)
    return html(
      page(
        'Add this device',
        `<h1>This link has expired</h1>
<p>A pairing link works once, for 10 minutes. Make a new one on a device that’s signed in (Settings → Phone &amp; devices), or on the computer Nocha runs on:
<code>bin/nocha pair</code>.</p>
<a class="button" href="/login">Sign in instead</a>`,
      ),
      410,
    )
  return html(
    page(
      'Add this device',
      `<h1>Add this device</h1>
<p>It gets a passkey for Nocha: from now on you sign in with Face ID, a fingerprint or the device’s code. Nothing to remember.</p>
<label for="name">This device’s name</label>
<input id="name" maxlength="60" value="${esc(name)}" autocomplete="off">
<button id="pair" data-code="${esc(code)}">Make a passkey</button>
<div id="done" hidden>
<p><strong>Done.</strong> On an iPhone: Share → Add to Home Screen, then open Nocha from there and sign in once with this passkey.</p>
<a class="button" href="/">Open Nocha</a>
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
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), credentials: 'same-origin' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || ('Nocha said ' + r.status))
    return j
  }
  const why = (e) => e && e.name === 'NotAllowedError' ? 'Cancelled, or it timed out: try again.' : (e && e.message) || String(e)
  if (!window.PublicKeyCredential) say('This browser can’t use passkeys. Try Safari or Chrome, up to date.')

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
      pair.hidden = true
      document.getElementById('name').disabled = true
      document.getElementById('done').hidden = false
    } catch (e) { say(why(e)); pair.disabled = false }
  })

  const login = document.getElementById('login')
  if (login) login.addEventListener('click', async () => {
    say(''); login.disabled = true
    try {
      const o = await post('/api/auth/login-options')
      const cred = await navigator.credentials.get({ publicKey: {
        ...o,
        challenge: bytes(o.challenge),
        allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: bytes(c.id) })),
      } })
      const r = cred.response
      await post('/api/auth/login', { response: {
        id: cred.id, rawId: b64(cred.rawId), type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: cred.getClientExtensionResults(),
        response: { clientDataJSON: b64(r.clientDataJSON), authenticatorData: b64(r.authenticatorData), signature: b64(r.signature),
                    userHandle: r.userHandle ? b64(r.userHandle) : undefined },
      } })
      location.replace(login.dataset.next || '/')
    } catch (e) { say(why(e)); login.disabled = false }
  })
})()
`
