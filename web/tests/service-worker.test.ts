// What the service worker (public/sw.js) keeps for offline, run here with a stand-in cache and network.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { expect, it, vi } from 'vitest'

const CODE = fs.readFileSync(path.join(import.meta.dirname, '../public/sw.js'), 'utf8')
const ORIGIN = 'https://nocha.test'
const full = (k: string | { url: string }) => new URL(typeof k === 'string' ? k : k.url, ORIGIN).href

class FakeCache {
  m = new Map<string, Response>()
  match = async (k: string | { url: string }) => this.m.get(full(k))?.clone()
  put = async (k: string | { url: string }, r: Response) => void this.m.set(full(k), r)
  delete = async (k: string | { url: string }) => this.m.delete(full(k))
  keys = async () => [...this.m.keys()].map((url) => ({ url }))
}

function worker() {
  const stores = new Map<string, FakeCache>()
  const caches = {
    open: async (n: string) => stores.get(n) ?? (stores.set(n, new FakeCache()), stores.get(n)!),
    delete: async (n: string) => stores.delete(n),
    keys: async () => [...stores.keys()],
  }
  const net = { answer: (_path: string): Response | Promise<Response> => new Response('') }
  const on: Record<string, (e: unknown) => void> = {}
  const self = { addEventListener: (n: string, f: (e: unknown) => void) => (on[n] = f), location: { origin: ORIGIN }, clients: { matchAll: async () => [] }, skipWaiting() {} }
  // As the browser marks an answer from the same site.
  const fetch = async (r: string | { url: string }) => {
    const res = await net.answer(new URL(full(r)).pathname)
    return Object.defineProperty(res, 'type', { value: 'basic' })
  }
  vm.runInNewContext(CODE, { self, caches, fetch, Response, URL, Headers, setTimeout, clearTimeout, console, Date })
  const wait = async (name: string, e: object) => {
    const all: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    on[name]({ ...e, waitUntil: (p: Promise<unknown>) => all.push(p), respondWith: (p: Promise<Response>) => (answer = p) })
    const res = await answer
    await Promise.all(all)
    return res
  }
  return {
    net,
    caches,
    /** A full page load, as the browser sees it: what's shown, without waiting for what goes on after. */
    start: (p: string) => {
      let shown!: Promise<Response>
      on.fetch({ request: { method: 'GET', mode: 'navigate', url: ORIGIN + p, headers: new Headers() }, waitUntil: () => {}, respondWith: (r: Promise<Response>) => (shown = r) })
      return { shown }
    },
    started: async (p: string) => {
      const said: unknown[] = []
      await wait('message', { data: { type: 'started', url: ORIGIN + p }, ports: [{ postMessage: (m: unknown) => said.push(m) }] })
      return said
    },
    theme: (icon: string) => wait('message', { data: { type: 'theme', icon } }),
    precache: () => wait('message', { data: { type: 'precache' } }),
    newBuild: async () => {
      const said: unknown[] = []
      await wait('message', { data: { type: 'new-build' }, ports: [{ postMessage: (m: unknown) => said.push(m) }] })
      return said
    },
    file: (p: string, range?: string, destination = 'image') => wait('fetch', { request: { method: 'GET', mode: 'no-cors', destination, url: ORIGIN + p, headers: new Headers(range ? { range } : {}) } }) as Promise<Response | undefined>,
    open: (p: string) => wait('fetch', { request: { method: 'GET', mode: 'navigate', url: ORIGIN + p, headers: new Headers() } }) as Promise<Response>,
  }
}

const build = (name: string, home: () => Response | Promise<Response>) => (p: string) =>
  p === '/offline-assets.json' ? Response.json({ build: name, files: [`/assets/${name}.js`] }) : p === '/' ? home() : new Response(p)
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const kept = async (w: ReturnType<typeof worker>, cache: string) => (await (await w.caches.open(cache)).keys()).map((r) => new URL(r.url).pathname)

it('keeps the old app until the new build’s is here', async () => {
  const w = worker()
  w.net.answer = build('one', () => new Response('home one'))
  await w.precache()
  // The connection goes, or Nocha restarts, between the new build's scripts and its page.
  for (const home of [offline, () => new Response('bad gateway', { status: 502 })]) {
    w.net.answer = build('two', home)
    await w.precache()
    expect(await kept(w, 'nocha-pages-v1')).toEqual(['/'])
    expect(await kept(w, 'nocha-assets')).toContain('/assets/one.js')
  }
  w.net.answer = offline
  expect(await (await w.open('/')).text()).toBe('home one')
  w.net.answer = build('two', () => new Response('home two'))
  await w.precache()
  expect(await kept(w, 'nocha-assets')).toEqual(['/assets/two.js'])
  w.net.answer = offline
  expect(await (await w.open('/')).text()).toBe('home two')
})

it('has a way to the saved copy while it waits for Nocha', async () => {
  const w = worker()
  w.net.answer = () => new Response('', { status: 502 })
  expect(await (await w.open('/todo')).text()).not.toContain('Open the saved copy')
  w.net.answer = build('one', () => new Response('home'))
  await w.precache()
  w.net.answer = () => new Response('', { status: 502 })
  expect(await (await w.open('/todo')).text()).toContain('<a href="/">Open the saved copy</a>')
})

it('shows the logo while a page is slow, then the page, asked for once', async () => {
  const w = worker()
  let asked = 0
  let answer = (_: Response) => {}
  w.net.answer = () => (asked++, new Promise<Response>((r) => (answer = r)))
  const first = w.start('/todo#t')
  const page = await first.shown
  expect(await page.text()).toContain('Opening Nocha')
  // Not here yet: still the logo, for the same request.
  expect(await (await w.start('/todo').shown).text()).toContain('Opening Nocha')
  const said = w.started('/todo')
  answer(new Response('to-do'))
  expect(await said).toEqual(['ready'])
  expect(await (await w.start('/todo').shown).text()).toBe('to-do')
  expect(asked).toBe(1)
  // Taken: the next load asks again.
  w.net.answer = () => new Response('newer')
  expect(await (await w.start('/todo').shown).text()).toBe('newer')
})

it('a quick page comes without the logo, and one shared to Nocha never has it', async () => {
  const w = worker()
  const after = (ms: number) => () => new Promise<Response>((r) => setTimeout(() => r(new Response('page')), ms))
  w.net.answer = after(20)
  expect(await (await w.start('/todo').shown).text()).toBe('page')
  w.net.answer = after(400)
  expect(await (await w.start('/share').shown).text()).toBe('page')
})

it('moves what’s shared after a # without sending it', async () => {
  const w = worker()
  let asked = 0
  w.net.answer = () => (asked++, new Response('page'))
  const res = await w.open(`/share?title=A&text=${'a%26b+'.repeat(10_000)}`)
  expect(res.status).toBe(302)
  expect(res.headers.get('location')).toBe(`${ORIGIN}/share#title=A&text=${'a%26b+'.repeat(10_000)}`)
  expect(asked).toBe(0)
})

it('draws the logo in the palette’s colours, only from Nocha’s own icons', async () => {
  const w = worker()
  w.net.answer = (p) => new Response(p === '/icons/icon-pine.svg' ? '<svg>pine</svg>' : '<svg>other</svg>')
  await w.theme('/icons/icon-pine.svg?v=1')
  await w.theme('https://elsewhere.test/icons/x.svg')
  w.net.answer = () => new Response('', { status: 502 })
  expect(await (await w.open('/todo')).text()).toContain('<svg>pine</svg>')
})

it('never drops Home for being old', async () => {
  const w = worker()
  w.net.answer = (p) => new Response(p)
  await w.open('/')
  for (let i = 0; i < 80; i++) await w.open(`/notes/${i}`)
  const pages = await kept(w, 'nocha-pages-v1')
  expect(pages).toContain('/')
  expect(pages.length).toBeLessThan(65)
})

it('fetches a new build’s files for a page still open, dropping nothing it may still need', async () => {
  const w = worker()
  w.net.answer = build('one', () => new Response('home one'))
  await w.precache()
  w.net.answer = build('two', () => new Response('home two'))
  expect(await w.newBuild()).toEqual(['done'])
  expect((await kept(w, 'nocha-assets')).sort()).toEqual(['/assets/one.js', '/assets/two.js'])
  w.net.answer = offline
  expect(await (await w.open('/')).text()).toBe('home one')
  // Said also when it couldn't: the page isn't left waiting.
  expect(await w.newBuild()).toEqual(['done'])
  w.net.answer = build('two', () => new Response('home two'))
  await w.precache()
  expect(await kept(w, 'nocha-assets')).toEqual(['/assets/two.js'])
})

it('keeps the files opened for offline, but Nocha’s no (signed out) is a no', async () => {
  const w = worker()
  const send = (text: string, etag: string, more: ResponseInit = {}) => () => new Response(text, { ...more, headers: { etag, 'content-length': String(text.length), 'content-security-policy': 'sandbox', ...more.headers } })
  const url = '/api/file/Attachments/a.png'
  w.net.answer = send('one', '1')
  expect(await (await w.file(url))!.text()).toBe('one')
  w.net.answer = send('three', '2')
  await w.file(url)
  for (const down of [offline, () => new Response('', { status: 502 })]) {
    w.net.answer = down
    const copy = (await w.file(url))!
    expect(copy.headers.get('content-security-policy')).toBe('sandbox')
    expect(await copy.text()).toBe('three')
  }
  w.net.answer = () => new Response('NOCHA_SIGNED_OUT', { status: 401 })
  expect((await w.file(url))!.status).toBe(401)
  // Opened by its link: to the sign-in page, which drops the copies.
  expect((await w.file(url, undefined, 'document'))!.headers.get('location')).toMatch(/\/login\?next=%2Fapi%2Ffile%2FAttachments%2Fa.png$/)
  // A video, asked from its start: kept whole, and offline from anywhere on. A part of one isn't kept.
  w.net.answer = send('movie', '3', { status: 206, headers: { 'content-range': 'bytes 0-4/5' } })
  await w.file('/api/file/v.mp4', 'bytes=0-')
  w.net.answer = send('vie', '3', { status: 206, headers: { 'content-range': 'bytes 2-4/5' } })
  await w.file('/api/file/part.mp4', 'bytes=2-')
  w.net.answer = offline
  const part = (await w.file('/api/file/v.mp4', 'bytes=2-'))!
  expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-4/5', 'vie'])
  await expect(w.file('/api/file/part.mp4')).rejects.toThrow()
  // As an iPhone asks: left to the browser.
  expect(await w.file('/api/file/v.mp4', 'bytes=0-1')).toBeUndefined()
})

/** A page that was slow: the logo shown, its answer in since. */
async function slow(w: ReturnType<typeof worker>, text: string) {
  let answer = (_: Response) => {}
  w.net.answer = () => new Promise<Response>((r) => (answer = r))
  await w.start('/todo').shown
  const said = w.started('/todo')
  answer(new Response(text))
  await said
  w.net.answer = () => new Response('newer')
}

it('a slow page nobody came back for isn’t shown later, nor after signing out', async () => {
  const w = worker()
  await slow(w, 'old')
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
  expect(await (await w.start('/todo').shown).text()).toBe('newer')
  clock.mockRestore()
  await slow(w, 'mine')
  await w.start('/login').shown
  expect(await (await w.start('/todo').shown).text()).toBe('newer')
})

it('two tabs waiting for the same slow page both get it', async () => {
  const w = worker()
  await slow(w, 'to-do')
  const [a, b] = [w.start('/todo').shown, w.start('/todo').shown]
  expect(await Promise.all([a, b].map(async (r) => (await r).text()))).toEqual(['to-do', 'to-do'])
})
