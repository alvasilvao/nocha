// Nocha's service worker: shows push notifications and opens Nocha when one is tapped, and
// keeps Nocha usable offline. Registered by src/lib/push.ts.
//
// Offline: what the phone has seen is kept here, and used when Nocha can't be reached.
// - The app's scripts, styles and fonts (/assets/…): all of this build's, fetched once
//   (offline-assets.json, written by the build: vite.config.ts), so every page works offline.
// - Data (GET /_serverFn/…: a channel, a thread, To-do, the sidebar…): the latest copy of each, by URL.
//   The URL is the same each time for the same view, so a channel opened before opens again offline.
//   Channels and notes also have a copy the page keeps itself, shown before Nocha answers (src/lib/saved-pages.ts).
// - Pages (a full load: the app starting): the latest copy of each, by URL; offline, / for any other.
//   Nocha down with no copy (restarting after a deploy, say): a page that waits for it (waitPage).
// - Pictures from the web (GET /api/img, through Nocha): kept when first shown and used from then
//   on, so a phone doesn't fetch them again (iOS drops its own cache when it likes).
// - Files of the notes (GET /api/file: a picture, a PDF): kept when opened, and used only when Nocha can't be reached.
// - A page that takes a moment (START_MS): Nocha's logo meanwhile (startPage), then the page, from the same request.
// Online, the network always comes first for data, pages and files; a copy is used only if Nocha doesn't answer within
// WAIT_MS (or at all). Pages are told (message 'net') whether what they see is live or a copy.
// Never touched: anything not GET (writes go straight to Nocha; offline they wait in the outbox,
// src/lib/outbox.ts), the rest of /api/… (live updates, voice, events), other sites.

const space = self.location?.href ? new URL(self.location.href).searchParams.get('space') : null
const scoped = (key) => (space ? key + '-' + space : key)
const ASSETS = 'nocha-assets'
const DATA = scoped('nocha-data-v1')
const PAGES = scoped('nocha-pages-v1')
const META = 'nocha-offline-meta'
const PICTURES = scoped('nocha-pictures-v1')
const FILES = scoped('nocha-files-v1') // signing out drops it, with DATA, PAGES and PICTURES (server/auth-pages.server.ts)
const KEEP = new Set([ASSETS, DATA, PAGES, META, PICTURES, FILES, scoped('nocha-pending-open')])
const WAIT_MS = 6000
const START_MS = 250 // a full page load shows the logo after this
const MAX_DATA = 400 // copies of data kept, the least recently fetched dropped first
const MAX_PAGES = 40
const MAX_PICTURES = 200 // the oldest dropped first
const MAX_FILE = 25 * 1024 * 1024 // a bigger one isn't kept
const MAX_FILES = 300 * 1024 * 1024 // all of them together, the oldest dropped first

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(precache().catch(() => {}))
})
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (!KEEP.has(k)) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)

/**
 * Fetches this build's scripts, styles and fonts that aren't kept yet, and drops other builds'.
 * When the build changed, the kept pages go too (they point at the old build's files), once the new
 * build's / is here: until then the old ones stay, so the app opens offline at any moment.
 * filesOnly: a page of the old build is still open (lib/new-build.ts): only the fetching, nothing dropped, as
 * that page may still load a file of its own.
 */
async function precache({ filesOnly = false } = {}) {
  const res = await fetch('/offline-assets.json', { cache: 'no-store' })
  if (!res.ok) return
  const { build, files } = await res.json()
  const meta = await caches.open(META)
  const was = await meta.match('/build')
  const assets = await caches.open(ASSETS)
  const have = new Set((await assets.keys()).map((r) => new URL(r.url).pathname))
  try {
    await Promise.all(
      files
        .filter((f) => !have.has(f))
        .map(async (f) => {
          const r = await fetch(f)
          if (r.ok) await assets.put(f, r)
        }),
    )
  } catch {
    return // offline again: the rest next time
  }
  if (filesOnly) return
  const same = was && (await was.text()) === build
  // / is what the app opens at: kept from the start (the page that installed the worker loaded
  // before it, so wasn't kept), and fetched again with each new build.
  if (!same || !(await (await caches.open(PAGES)).match('/'))) {
    let home
    try {
      home = await fetch('/', { credentials: 'same-origin' })
    } catch {}
    // Not here (offline again, Nocha restarting, or signed out: /login instead): what's kept stays, and
    // the next time tries again, as the build isn't marked as done.
    if (!home?.ok || home.redirected || (home.headers.get('x-nocha-space') || null) !== space) return
    if (was && !same) await caches.delete(PAGES)
    await (await caches.open(PAGES)).put('/', home)
  }
  if (!same) {
    const keep = new Set(files)
    for (const r of await assets.keys()) if (!keep.has(new URL(r.url).pathname)) await assets.delete(r)
  }
  await meta.put('/build', new Response(build))
}

// A page asks once it's up (src/lib/offline.ts): a new build may have come since the worker started.
// It also asks whether Nocha answered last time: a page that started from a kept copy can't tell.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'precache') event.waitUntil(precache().catch(() => {}))
  if (event.data?.type === 'new-build')
    event.waitUntil(
      precache({ filesOnly: true })
        .catch(() => {})
        .then(() => event.ports[0]?.postMessage('done')),
    )
  if (event.data?.type === 'status' && offline !== null) event.source?.postMessage({ type: 'net', offline })
  // The palette's colours, for waitPage.
  if (event.data?.type === 'theme' && event.data.theme)
    event.waitUntil(caches.open(META).then((c) => c.put('/theme', new Response(JSON.stringify(event.data.theme)))))
  // Its logo, for the same pages: drawn in them, as there may be no connection to fetch it over then.
  if (event.data?.type === 'theme' && event.data.icon) event.waitUntil(keepLogo(event.data.icon).catch(() => {}))
  // startPage asks when the page it stands in for is here.
  if (event.data?.type === 'started') {
    const answer = startingAt(event.data.url)
    const say = () => event.ports[0]?.postMessage('ready')
    event.waitUntil(answer ? answer.then(say, say) : Promise.resolve(say()))
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname
  if (path === '/api/img') return event.respondWith(picture(event))
  // Asked in parts (a video): only from somewhere to the end, as Chrome does. Others go straight to Nocha.
  if (path.startsWith('/api/file/')) return /^(bytes=\d+-)?$/.test(req.headers.get('range') || '') ? event.respondWith(file(event)) : undefined
  if (path.startsWith('/api/') || path === '/sw.js' || path === '/offline-assets.json') return
  if ((req.headers.get('accept') || '').includes('text/event-stream')) return
  if (path.startsWith('/assets/')) return event.respondWith(fromAssets(req))
  if (path.startsWith('/_serverFn/') && (req.headers.get('x-nocha-space') || null) !== space) return
  if (path.startsWith('/_serverFn/'))
    return event.respondWith(networkFirst(event, DATA, MAX_DATA, { fallback: unavailable }))
  if (req.mode === 'navigate') return event.respondWith(page(event))
  if (path.startsWith('/icons/') || path.startsWith('/brand/') || path === '/manifest.webmanifest')
    return event.respondWith(networkFirst(event, PAGES, MAX_PAGES, { report: false }))
})

async function fromAssets(req) {
  const cache = await caches.open(ASSETS)
  const hit = await cache.match(req, { ignoreSearch: true })
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok) await cache.put(req, res.clone()).catch(() => {})
  return res
}

/** A picture from the web: the kept one, else Nocha's, kept for next time (not a failure). */
async function picture(event) {
  const cache = await caches.open(PICTURES)
  const hit = await cache.match(event.request)
  if (hit) return hit
  const res = await fetch(event.request)
  if (res.ok) {
    const copy = res.clone()
    // Trimmed at every put: a phone stops the worker too often to count puts between trims.
    event.waitUntil(
      cache
        .put(event.request, copy)
        .then(() => trim(cache, MAX_PICTURES))
        .catch(() => {}),
    )
  }
  return res
}

/** A file of the notes: Nocha's answer, whatever it is (signed out, gone), and the kept copy only if there's none. */
async function file(event) {
  const key = event.request.url.replace(/[?#].*$/, '')
  const net = fetch(event.request).then((res) => {
    if (res.ok && (res.headers.get('x-nocha-space') || null) === space) event.waitUntil(keepFile(key, res).catch(() => {}))
    // Opened by its link while signed out: to sign in, then back. Nocha can't tell from here that it's a page's.
    if (res.status === 401 && event.request.destination === 'document') return Response.redirect(`${self.location.origin}/login?next=${encodeURIComponent(new URL(key).pathname)}`, 302)
    return res
  })
  const cache = await caches.open(FILES)
  const kept = await cache.match(key)
  if (!kept) return net
  event.waitUntil(net.catch(() => {}))
  let timer
  const late = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS, null)))
  const first = await Promise.race([net.catch(() => null), late])
  clearTimeout(timer)
  if (first && !isDown(first)) return first
  const from = /^bytes=(\d+)-$/.exec(event.request.headers.get('range') || '')
  if (!from) return kept
  const body = await kept.blob()
  const start = Number(from[1])
  if (start >= body.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${body.size}` } })
  const headers = new Headers(kept.headers)
  headers.set('content-range', `bytes ${start}-${body.size - 1}/${body.size}`)
  headers.set('content-length', String(body.size - start))
  return new Response(body.slice(start), { status: 206, headers })
}

/** Keeps a whole file (also one sent as the part from its start to its end), unless this version is kept already. */
async function keepFile(key, res) {
  const size = Number(res.headers.get('content-length'))
  if (!size || size > MAX_FILE) return
  if (res.status === 206 && res.headers.get('content-range') !== `bytes 0-${size - 1}/${size}`) return
  // At once, before the page reads it.
  const copy = res.clone()
  const cache = await caches.open(FILES)
  const was = await cache.match(key)
  if (was && was.headers.get('etag') === res.headers.get('etag')) return void copy.body?.cancel()
  const headers = new Headers(copy.headers)
  headers.delete('content-range')
  await cache.delete(key)
  await cache.put(key, new Response(copy.body, { headers }))
  const sizes = await Promise.all((await cache.keys()).map(async (k) => [k, Number((await cache.match(k))?.headers.get('content-length'))]))
  let total = sizes.reduce((sum, [, n]) => sum + n, 0)
  for (const [k, n] of sizes) {
    if (total <= MAX_FILES) break
    await cache.delete(k)
    total -= n
  }
}

/**
 * The network's answer, kept for later; the kept one if the network fails (or Nocha is down),
 * or doesn't answer within WAIT_MS (the network's answer still replaces the copy when it comes).
 * With no copy, a failure goes to `fallback` ('offline': no answer at all; 'down': isDown).
 * report: whether this says if Nocha can be reached (not for icons: the browser's own cache can
 * answer those with Nocha down).
 */
async function networkFirst(event, name, max, { key = event.request, report = true, fallback } = {}) {
  // The network first, at once (not after looking in the cache). Its answer goes to the page as
  // soon as it comes; keeping a copy happens after, so the page never waits for the cache (slow on a
  // phone) nor for the whole body to be read into it.
  const net = fetch(event.request).then((res) => {
    if (res.ok && res.type === 'basic' && (res.headers.get('x-nocha-space') || null) === space) event.waitUntil(keep(name, key, res.clone(), max).catch(() => {}))
    if (report) tell(isDown(res))
    return res
  })
  const cache = await caches.open(name)
  const kept = await cache.match(key)
  if (!kept) {
    let res
    try {
      res = await net
    } catch (e) {
      if (report) tell(true)
      if (fallback) return fallback('offline')
      throw e
    }
    return isDown(res) && fallback ? fallback('down') : res
  }
  event.waitUntil(net.catch(() => {}))
  let timer
  const late = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS, 'late')))
  const first = await Promise.race([net.catch(() => 'failed'), late])
  clearTimeout(timer)
  if (first !== 'failed' && first !== 'late' && !isDown(first)) return first
  if (report) tell(true)
  return asCopy(kept)
}

/** A kept copy, saying so to the page's timings (src/lib/data-timing.ts), in place of how long Nocha once took. */
function asCopy(kept) {
  const headers = new Headers(kept.headers)
  headers.set('server-timing', 'copy')
  return new Response(kept.body, { status: kept.status, statusText: kept.statusText, headers })
}

/**
 * Nocha down or restarting: tailscale serve's 502 (503, 504) with no answer from Nocha behind
 * it. Not Nocha's own errors (a 500 with JSON, from a server function that threw): those are
 * bugs to show, not hide behind a copy or a "restarting" page.
 */
function isDown(res) {
  if (![502, 503, 504].includes(res.status)) return false
  return !res.headers.has('x-tss-serialized') && !(res.headers.get('content-type') || '').includes('json')
}

/**
 * Data Nocha didn't give, with no copy kept: one plain answer the page recognises (lib/errors.ts,
 * isUnavailable), in place of a 502 with no body (tailscale serve, while Nocha restarts) or a
 * failed request, which the page would show as "Invariant failed" or "Failed to fetch".
 */
const unavailable = (why) =>
  new Response(`NOCHA_UNAVAILABLE:${why}`, { status: 503, headers: { 'content-type': 'text/plain' } })

/** Full page loads Nocha hasn't answered yet, by address: startPage is on screen, and loads it again for the answer. */
const starting = new Map()
/** One nobody came back for (the app closed meanwhile) is an old page soon: not shown after this. */
const STARTED_MS = 15_000
function startingAt(key) {
  const s = starting.get(key)
  if (s?.since && Date.now() - s.since > STARTED_MS) starting.delete(key)
  return starting.get(key)?.answer
}

/** A full page load (pageAnswer), with the logo on screen if it takes a moment. */
async function page(event) {
  const url = new URL(event.request.url)
  // Something shared to Nocha is in the address: no copy kept, and never swapped for another page.
  // After a ? (Android's share sheet, an older Shortcut) it moves after a #, before anything is sent: it
  // stays on the device, and Nocha would refuse an address over 16 KB (lib/share.ts).
  if (url.pathname === '/share' && url.search) return Response.redirect(`${url.origin}/share#${url.search.slice(1)}`, 302)
  if (url.pathname === '/share')
    return fetch(event.request).then(
      async (res) => (isDown(res) ? waiting('down') : res),
      () => waiting('offline'),
    )
  url.hash = ''
  const key = url.href
  // Signed out: what was asked for before isn't for whoever is here now.
  if (url.pathname === '/login') starting.clear()
  const kept = startingAt(key)
  const answer = kept ?? pageAnswer(event, url)
  event.waitUntil(answer.catch(() => {}))
  let timer
  const late = new Promise((resolve) => (timer = setTimeout(resolve, START_MS, null)))
  const first = await Promise.race([answer, late]).finally(() => clearTimeout(timer))
  if (first) {
    starting.delete(key)
    // Two tabs may be waiting for the same one: an answer is read once.
    return kept ? first.clone() : first
  }
  if (!kept) {
    const s = { answer, since: 0 }
    const here = () => (s.since = Date.now())
    answer.then(here, here)
    starting.set(key, s)
  }
  return new Response(await startPage(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}

/**
 * As networkFirst. Offline with no copy of this URL, the app opens at / (kept)
 * instead. Nocha down (restarting, say) or nothing kept: a page that waits for it and then loads
 * this URL again.
 */
function pageAnswer(event, url) {
  return networkFirst(event, PAGES, MAX_PAGES, {
    key: url.href,
    fallback: async (why) => {
      if (why === 'offline' && url.pathname !== '/' && (await (await caches.open(PAGES)).match('/')))
        return Response.redirect('/', 302)
      return waiting(why)
    },
  })
}

const waiting = async (why) =>
  new Response(await waitPage(why, !!(await (await caches.open(PAGES)).match('/'))), { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })

const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#f3ede1"/><mask id="gap"><rect width="64" height="64" fill="#fff"/><rect x="20" y="20" width="37" height="37" rx="12" fill="#000"/></mask><rect x="11" y="11" width="32" height="32" rx="9" fill="#2a3fd1" mask="url(#gap)"/><rect x="24" y="24" width="29" height="29" rx="9" fill="#ff5a36"/></svg>'

/** The logo in the palette's colours, as the app last said (src/lib/offline.ts). */
async function keepLogo(icon) {
  const url = new URL(icon, self.location.origin)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/icons/')) return
  const res = await fetch(url.href)
  const svg = res.ok ? await res.text() : ''
  if (svg.startsWith('<svg')) await (await caches.open(META)).put('/logo', new Response(svg))
}

/**
 * How these pages look: in the palette's colours, as the app last sent them (src/lib/offline.ts), else
 * Cream & cobalt's; and the logo, breathing, as on a page of the app that's slow (src/components/PageShell.tsx).
 */
async function look() {
  const meta = await caches.open(META)
  let t = null
  try {
    t = await (await meta.match('/theme'))?.json()
  } catch {}
  const ok = (v) => typeof v === 'string' && /^[a-z]+\([\d.,%\s/a-z-]+\)$|^#[0-9a-f]{3,8}$/i.test(v) && !/rgba\(0, 0, 0, 0\)/.test(v)
  const themed = t && ['bg', 'fg', 'accent', 'line', 'mute'].every((k) => ok(t[k]))
  const vars = themed
    ? `:root { color-scheme: ${t.dark ? 'dark' : 'light'}; --bg: ${t.bg}; --fg: ${t.fg}; --mute: ${t.mute}; --line: ${t.line}; --accent: ${t.accent} }`
    : `:root { color-scheme: light dark; --bg: #f6f1e7; --fg: #1a1c2b; --mute: #5f5a4f; --line: #ded4c0; --accent: #2a3fd1 }
  @media (prefers-color-scheme: dark) { :root { --bg: #13141c; --fg: #f3ede1; --mute: #a8a395; --line: #30334a; --accent: #8c9bff } }`
  const logo = `<div class="logo" aria-hidden="true">${(await (await meta.match('/logo'))?.text()) ?? MARK}</div>`
  return {
    logo,
    vars: `${vars}
  .logo { width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 22%; box-shadow: 0 1px 2px rgb(0 0 0 / 8%); animation: breathe 2s ease-in-out infinite }
  .logo svg { display: block }
  @keyframes breathe { 50% { transform: scale(0.92); opacity: 0.75 } }
  @media (prefers-reduced-motion: reduce) { .logo { animation: none } }`,
  }
}

/**
 * The app starting, when that takes a moment: the logo, until the page is here. It then loads the same address
 * again, which gets the answer to the first request (`starting`), not a new one.
 */
async function startPage() {
  const { vars, logo } = await look()
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark"><title>Nocha</title>
<style>
  ${vars}
  html, body { height: 100%; margin: 0 }
  body { display: grid; place-items: center; background: var(--bg); color: var(--fg); text-align: center;
    font: 600 16px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif }
  p { margin: 0; min-height: 1.45em }
  #status { margin-top: 4px; color: var(--mute); font-size: 0.875rem; font-weight: 400 }
</style></head>
<body><main>
  ${logo}
  <p>Opening Nocha…</p>
  <p id="status" role="status"></p>
</main>
<script>
  // Since when, for the page's timings (src/lib/data-timing.ts).
  let since = Date.now()
  try {
    since = Number(sessionStorage.getItem('nocha:starting')) || Math.round(performance.timeOrigin)
    sessionStorage.setItem('nocha:starting', since)
  } catch {}
  setTimeout(() => (document.getElementById('status').textContent = 'It’s taking longer than usual.'), Math.max(0, since + 8000 - Date.now()))
  let done = false
  const open = () => done || ((done = true), location.reload())
  // The worker was stopped meanwhile, and forgot: asked anew.
  setTimeout(open, 12000)
  navigator.serviceWorker.ready.then((reg) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = open
    ;(navigator.serviceWorker.controller || reg.active).postMessage({ type: 'started', url: location.href.replace(/#.*$/, '') }, [port2])
  })
</script>
</body></html>`
}

/**
 * "Nocha is restarting" / "can't be reached": checks every 2 s and loads the page when it answers.
 * With / kept (`home`), a link to it: the app from this device's copies, without waiting.
 */
async function waitPage(why, home) {
  const down = why === 'down'
  const { vars, logo } = await look()
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark"><title>Nocha</title>
<style>
  ${vars}
  html, body { height: 100%; margin: 0 }
  body { display: grid; place-items: center; background: var(--bg); color: var(--fg);
    font: 16px/1.45 Lato, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    padding: env(safe-area-inset-top) 24px env(safe-area-inset-bottom) }
  main { max-width: 22rem; text-align: center }
  h1 { font-size: 1.15rem; margin: 0 0 6px }
  p { margin: 0; color: var(--mute); font-size: 0.95rem }
  button, a { display: inline-block; margin: 22px 4px 0; text-decoration: none; font: inherit; font-size: 0.95rem; color: var(--accent); background: none;
    border: 1px solid var(--line); border-radius: 999px; padding: 8px 18px }
  #status { margin-top: 14px; font-size: 0.8rem }
</style></head>
<body><main>
  ${logo}
  <h1>${down ? 'Nocha is restarting' : 'Nocha can’t be reached'}</h1>
  <p>${down ? 'Probably an update going in. This page opens by itself as soon as it’s back.' : 'Check the connection (and Tailscale). This page opens by itself as soon as Nocha answers.'}</p>
  <button type="button" onclick="check(true)">Try now</button>
  ${home ? '<a href="/">Open the saved copy</a>' : ''}
  <p id="status" role="status"></p>
</main>
<script>
  let tries = 0
  async function check(now) {
    tries++
    try {
      const r = await fetch('/offline-assets.json', { cache: 'no-store' })
      if (r.ok) return location.reload()
    } catch {}
    document.getElementById('status').textContent = now ? 'Still not answering.' : tries > 15 ? 'Still waiting…' : ''
  }
  setInterval(() => document.visibilityState === 'visible' && check(false), 2000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check(false))
</script>
</body></html>`
}

/** Keeps a copy (put last, so trimming drops the least recently fetched), trimming every TRIM_EVERY puts. */
const TRIM_EVERY = 20
const puts = new Map()
async function keep(name, key, res, max) {
  const cache = await caches.open(name)
  await cache.delete(key)
  await cache.put(key, res)
  const n = (puts.get(name) ?? 0) + 1
  puts.set(name, n % TRIM_EVERY)
  if (n >= TRIM_EVERY) await trim(cache, max)
}

async function trim(cache, max) {
  // Never /: it's what the app opens at.
  const keys = (await cache.keys()).filter((r) => new URL(r.url).pathname !== '/')
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k)
}

// Tells the pages whether what they show is live (false) or a kept copy (true), when that changes.
let offline = null
function tell(now) {
  if (offline === now) return
  offline = now
  self.clients.matchAll({ type: 'window' }).then((all) => all.forEach((c) => c.postMessage({ type: 'net', offline: now })))
}

// Payload from server/push.server.ts: { title, body, tag, url, unread }.
self.addEventListener('push', (event) => {
  let data
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'Nocha', body: event.data ? event.data.text() : '' }
  }
  if ((data.space || null) !== space) return
  // The earlier one with this tag is closed first: not every system replaces it by itself.
  const earlier = data.tag
    ? self.registration
        .getNotifications({ tag: data.tag })
        .then((all) => all.forEach((n) => n.close()))
        .catch(() => {})
    : Promise.resolve()
  const shown = earlier.then(() =>
    self.registration.showNotification(data.title || 'Nocha', {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: data.icon || undefined,
      data: { space, url: data.url || '/', nid: typeof data.nid === 'number' ? data.nid : null },
    }),
  )
  // The unread count on the app icon (iOS 16.4+, Chrome on desktop).
  const badge =
    typeof data.unread === 'number' && 'setAppBadge' in self.navigator
      ? (data.unread > 0 ? self.navigator.setAppBadge(data.unread) : self.navigator.clearAppBadge()).catch(() => {})
      : Promise.resolve()
  event.waitUntil(Promise.all([shown, badge]))
})

// Tap: an open Nocha window goes to the message, else a new one opens there. On an iPhone neither is
// reliable (a frozen page can miss the message; a new window can open at / instead), so the link is
// first saved where the page looks for it whenever it starts or comes back into view
// (takePendingOpen in src/lib/push.ts). Whichever gets there first uses it, once.
const PENDING_CACHE = scoped('nocha-pending-open')
const PENDING_KEY = '/__pending-open'

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  if ((event.notification.data?.space || null) !== space) return
  // Only Nocha's own pages: a payload naming another site opens Nocha's home instead.
  const target = new URL(event.notification.data?.url || '/', self.location.origin)
  const url = target.origin === self.location.origin ? target.href : new URL('/', self.location.origin).href
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(PENDING_CACHE)
        await cache.put(PENDING_KEY, new Response(JSON.stringify({ url, at: Date.now() })))
      } catch {}
      // Tapped: read on the notifications page too (src/routes/api/notifications.ts).
      const nid = event.notification.data?.nid
      if (typeof nid === 'number')
        fetch('/api/notifications', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-nocha-space': space || '' },
          body: JSON.stringify({ read: nid }),
          keepalive: true,
        }).catch(() => {})
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const win = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (win) {
        await win.focus()
        // The page navigates itself (client-side, no reload): see src/routes/__root.tsx.
        win.postMessage({ type: 'open', url })
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})
