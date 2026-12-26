#!/usr/bin/env node
// Sums up logs/nocha-perf.jsonl (the timings Nocha's pages send: src/lib/perf.ts): the slowest kinds
// of tap and page, live updates, the frozen frames, and how slow taps split by device and by how
// fresh the page or its build was. Usage: node scripts/perf-report.mjs [--days N] [--app home-screen|tab|wide] [--dev iphone|ipad|mac|…]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : dflt
}
const days = Number(opt('days', 7))
const appFilter = opt('app', null)
const devFilter = opt('dev', null)
const root = process.env.NOCHA_HOME || path.join(os.homedir(), 'nocha') // the data folder (paths.server.ts)
const files = ['nocha-perf.1.jsonl', 'nocha-perf.jsonl'].map((f) => path.join(root, 'logs', f)).filter((f) => fs.existsSync(f))
if (!files.length) {
  console.log('No timings yet (logs/nocha-perf.jsonl). Use Nocha for a while, then run this again.')
  process.exit(0)
}
const since = Date.now() - days * 86_400_000
const rows = files
  .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
  .filter(Boolean)
  .map((l) => {
    try {
      return JSON.parse(l)
    } catch {
      return null
    }
  })
  .filter((r) => r && r.at >= since && (!appFilter || r.app === appFilter) && (!devFilter || r.dev === devFilter))

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0
}
// A page's kind: /channels/daily stays as it is, a note or a message becomes /notes/… or /messages/….
const pageKind = (p) => (p.startsWith('/notes/') ? '/notes/…' : /^\/(messages|m)\//.test(p) ? '/messages/…' : p)
const table = (title, groups, cols) => {
  const list = [...groups].sort((a, b) => pct(b[1].map(cols[0][1]), 90) - pct(a[1].map(cols[0][1]), 90))
  if (!list.length) return
  console.log(`\n${title}`)
  console.log(`  ${'count'.padStart(5)}  ${cols.map(([n]) => `${n} median / p90`.padStart(22)).join('')}  what`)
  for (const [k, v] of list.slice(0, 20))
    console.log(`  ${String(v.length).padStart(5)}  ${cols.map(([, f]) => `${pct(v.map(f), 50)} / ${pct(v.map(f), 90)} ms`.padStart(22)).join('')}  ${k}`)
}
const group = (xs, key) => {
  const m = new Map()
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x])
  return m
}

const by = group(rows, (r) => r.kind)
const apps = [...group(rows, (r) => r.app ?? '?')].map(([a, v]) => `${a} ${v.length}`).join(', ')
console.log(`${rows.length} timings over the last ${days} days (${apps})`)
const boots = (by.get('boot') ?? []).map((r) => r.ms)
if (boots.length) console.log(`\nApp start (page load to running): median ${pct(boots, 50)} ms, p90 ${pct(boots, 90)} ms, ${boots.length} starts`)
table('Taps, by what was tapped (first change on screen; until it settled)', group(by.get('tap') ?? [], (r) => `${r.what}  (${pageKind(r.path)})`), [
  ['first', (r) => r.ms],
  ['settled', (r) => r.doneMs ?? r.ms],
])
table('Recording starting, by step (“now”: the page is held for it; “wait”: it isn’t)', group(by.get('mic') ?? [], (r) => r.what), [['took', (r) => r.ms]])
// Which steps a frozen frame fell in: it ends at `at`, a step starts there.
const frozen = (by.get('jank') ?? []).flatMap((j) =>
  (by.get('mic') ?? []).flatMap((m) => {
    const ms = Math.min(j.at, m.at + m.ms) - Math.max(j.at - j.ms, m.at)
    return ms > 20 && m.dev === j.dev ? [{ ms, what: m.what }] : []
  }),
)
table('Page frozen while recording started, by the step it was in', group(frozen, (r) => r.what), [['frozen', (r) => r.ms]])
const live = (by.get('live') ?? []).map((r) => r.ms)
if (live.length) console.log(`\nLive updates (a change elsewhere to the page shown again): median ${pct(live, 50)} ms, p90 ${pct(live, 90)} ms, ${live.length} updates`)
table('Pages opening (route change to page shown)', group(by.get('nav') ?? [], (r) => pageKind(r.path)), [['open', (r) => r.ms]])
// Where the wait went, for those that say (logged since lib/data-timing.ts): data already here, a copy
// kept on the device, or Nocha's answer, split into its own time, the network's and the drawing.
const src = (r) => (r.data === undefined ? 'already loaded' : r.copy ? 'kept copy' : 'from Nocha')
const says = new Set((by.get('nav') ?? []).filter((r) => r.data !== undefined).map((r) => r.build))
const split = [
  ['total', (r) => r.ms],
  ['server', (r) => r.srv ?? 0],
  ['network', (r) => Math.max(0, (r.data ?? 0) - (r.srv ?? 0))],
  ['drawing', (r) => Math.max(0, r.ms - (r.data ?? 0))],
]
table('Pages opening, by where the data came from', group((by.get('nav') ?? []).filter((r) => says.has(r.build)), src), split)
table('App start, by where the page came from', group((by.get('boot') ?? []).filter((r) => r.data !== undefined), src), split)
// Gaps over 5 s are the app off screen (logged that way before src/lib/perf.ts stopped it), not jank.
const jank = (by.get('jank') ?? []).filter((r) => r.ms < 5000)
if (jank.length) {
  table('Frozen frames (over 100 ms), by what came just before', group(jank, (r) => `${r.what || '(page change)'}  (${pageKind(r.path)})`), [['frame', (r) => r.ms]])
  console.log(`\n${jank.length} frozen frames in all; longest ${Math.max(...jank.map((r) => r.ms))} ms`)
}

// Link taps that opened no page, or took over half a second to start: where each stopped.
const links = by.get('link') ?? []
if (links.length) {
  const bad = links.filter((r) => r.nav === undefined || r.nav > 500)
  console.log(`\nLink taps: ${links.length}, of which ${bad.length} opened nothing or started over 500 ms late`)
  for (const r of bad.slice(-20))
    console.log(
      `  ${new Date(r.at).toLocaleString('sv')}  ${r.dev ?? '?'}  ${r.click === undefined ? 'no click' : `click ${r.click} ms`}, ` +
        `${r.nav === undefined ? 'no page' : `page ${r.nav} ms`}, finger down ${r.held ?? '?'} ms  ${r.what}  (${pageKind(r.path)})`,
    )
}

// Slow taps (over 1 s), split: which device, and how long the page had been open and since its build.
// Only entries that say (logged since lib/perf.ts sends dev, up and build).
const taps = (by.get('tap') ?? []).filter((r) => r.dev)
if (taps.length) {
  const share = (title, key) => {
    const g = [...group(taps, key)].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    console.log(`\n${title}`)
    for (const [k, v] of g) {
      const slow = v.filter((r) => r.ms > 1000).length
      console.log(`  ${String(k).padEnd(16)} ${String(v.length).padStart(5)} taps  ${String(slow).padStart(4)} over 1 s (${((100 * slow) / v.length).toFixed(1)}%)  median ${pct(v.map((r) => r.ms), 50)} ms`)
    }
  }
  const bucket = (ms) => (ms < 60_000 ? 'a <1 min' : ms < 600_000 ? 'b 1-10 min' : ms < 3_600_000 ? 'c 10-60 min' : 'd >1 h')
  share('Taps by device', (r) => r.dev)
  share('Taps by how long the page had been open', (r) => bucket(r.up ?? 0))
  share('Taps by the age of the page\'s build', (r) => (/^[a-z0-9]+$/.test(r.build ?? '') ? bucket(r.at - parseInt(r.build, 36)) : '?'))
}
