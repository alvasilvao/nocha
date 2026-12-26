// Timings Nocha's pages measure on the device in use (lib/perf.ts), one JSON line each in
// logs/nocha-perf.jsonl: how long a tap took to change the screen, a page to open, and any frame that
// froze. To find what feels slow on the phone, where the desktop's measurements can't tell.
// `node scripts/perf-report.mjs` sums them up.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './db.server'

const PERF_LOG = path.join(ROOT, 'logs', 'nocha-perf.jsonl')
/** Past this the log moves to nocha-perf.1.jsonl (replacing the one there) and starts again. */
const MAX_BYTES = 5_000_000

type PerfEntry = {
  /** tap: pointer down to the first paint that changed the page; nav: a route change to its page shown; jank: a frozen frame; boot: page load to the app running; mic: a step of a recording starting (`what`). */
  kind: 'tap' | 'nav' | 'jank' | 'boot' | 'live' | 'link' | 'mic'
  ms: number
  /** When it happened (ms since 1970). */
  at: number
  /** The page it happened on. */
  path: string
  /** What was tapped (its label), or where a nav went. */
  what?: string
  /** For a tap: until the screen stopped changing. */
  doneMs?: number
  /** For a link tap (kind link): from lifting the finger to the browser's click, and to the app
   *  beginning to move (left out: it never did), and how long the finger was down. */
  click?: number
  nav?: number
  held?: number
  /** For a page opening (nav) or the app starting (boot): until its data was here (the rest is drawing),
   *  the server's part of that, and whether any of it was a copy kept on the device (lib/data-timing.ts). */
  data?: number
  srv?: number
  copy?: boolean
  /** Home Screen app, Safari tab or wide screen. */
  app?: string
  /** iphone, ipad, mac, linux, … (lib/perf.ts device()). */
  dev?: string
  /** How long the page had been open (ms since it loaded). */
  up?: number
  /** The page's build (lib/build.ts): base-36 ms of when it was built. */
  build?: string
}

const KINDS = new Set(['tap', 'nav', 'jank', 'boot', 'live', 'link', 'mic'])
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 600_000 ? Math.round(v) : undefined)

/** The entries in a request body that look right; anything else is dropped. */
export function checkPerf(body: unknown): PerfEntry[] {
  if (!Array.isArray(body)) throw new Error('send an array')
  const out: PerfEntry[] = []
  for (const e of body.slice(0, 200)) {
    if (!e || typeof e !== 'object') continue
    const r = e as Record<string, unknown>
    const ms = num(r.ms)
    // A time from this device's clock: since 2023, and not much ahead of ours.
    const at = typeof r.at === 'number' && r.at > 1.67e12 && r.at < Date.now() + 86_400_000 ? Math.round(r.at) : undefined
    if (!KINDS.has(r.kind as string) || ms === undefined || at === undefined) continue
    out.push({
      kind: r.kind as PerfEntry['kind'],
      ms,
      at,
      path: str(r.path, 200) ?? '',
      ...(str(r.what, 80) ? { what: str(r.what, 80) } : {}),
      ...(num(r.doneMs) !== undefined ? { doneMs: num(r.doneMs) } : {}),
      ...(num(r.click) !== undefined ? { click: num(r.click) } : {}),
      ...(num(r.nav) !== undefined ? { nav: num(r.nav) } : {}),
      ...(num(r.held) !== undefined ? { held: num(r.held) } : {}),
      ...(num(r.data) !== undefined ? { data: num(r.data) } : {}),
      ...(num(r.srv) !== undefined ? { srv: num(r.srv) } : {}),
      ...(typeof r.copy === 'boolean' ? { copy: r.copy } : {}),
      ...(str(r.app, 20) ? { app: str(r.app, 20) } : {}),
      ...(typeof r.dev === 'string' && /^[a-z]{1,12}$/.test(r.dev) ? { dev: r.dev } : {}),
      ...(typeof r.up === 'number' && Number.isFinite(r.up) && r.up >= 0 && r.up < 1e10 ? { up: Math.round(r.up) } : {}),
      ...(typeof r.build === 'string' && /^[a-z0-9]{1,16}$/.test(r.build) ? { build: r.build } : {}),
    })
  }
  return out
}

export function recordPerf(entries: PerfEntry[], file = PERF_LOG) {
  if (!entries.length) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, file.replace(/\.jsonl$/, '.1.jsonl'))
  } catch {
    // No log yet.
  }
  fs.appendFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
}
