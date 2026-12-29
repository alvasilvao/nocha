// Where the wait for a page went (lib/perf.ts): the browser's own record of each request for data
// (/_serverFn/…), with how long Nocha says it took (Server-Timing: server/compress.server.ts) or that
// it was a copy kept on this device (public/sw.js). Browser only.

type Timing = { data?: number; srv?: number; copy?: boolean }
export type DataRequest = { responseEnd: number; serverTiming?: readonly { name: string; duration: number }[] }

/** Requests remembered: more than one page change makes. */
const KEPT = 40

/** The requests for data as they finish. Watched, not read from the page's list, which fills up at 250. */
export function watchData() {
  let list: DataRequest[] = []
  const add = (entries: PerformanceEntry[]) => {
    for (const e of entries) if (new URL(e.name, location.href).pathname.startsWith('/_serverFn/')) list.push(e as PerformanceResourceTiming)
    list = list.slice(-KEPT)
  }
  const observer = typeof PerformanceObserver === 'undefined' ? null : new PerformanceObserver((l) => add(l.getEntries()))
  observer?.observe({ type: 'resource' })
  return {
    recent: () => {
      add(observer?.takeRecords() ?? [])
      return list
    },
    stop: () => observer?.disconnect(),
  }
}

/** Of the requests answered between `from` and `to`: until the last, the server's longest, and if any was a copy. */
export function dataTiming(requests: readonly DataRequest[], from: number, to: number): Timing {
  const mine = requests.filter((r) => r.responseEnd > from && r.responseEnd <= to)
  if (!mine.length) return {}
  return { data: Math.max(...mine.map((r) => r.responseEnd)) - from, ...serverPart(mine) }
}

/** How long the logo was on screen before this page came (public/sw.js startPage): part of the app's start, not in the page's own clock. */
export const startWait = (() => {
  if (typeof window === 'undefined') return 0
  try {
    const since = Number(sessionStorage.getItem('nocha:starting'))
    sessionStorage.removeItem('nocha:starting')
    const ms = performance.timeOrigin - since
    return since && ms > 0 && ms < 120_000 ? ms : 0
  } catch {
    return 0
  }
})()

/** The same for the page the app started from. */
export function bootTiming(): Timing {
  const page = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (!page?.responseEnd) return {}
  return { data: startWait + page.responseEnd, ...serverPart([page]) }
}

function serverPart(requests: readonly DataRequest[]): Timing {
  const said = requests.flatMap((r) => r.serverTiming ?? [])
  const took = said.filter((t) => t.name === 'nocha').map((t) => t.duration)
  return { ...(took.length ? { srv: Math.max(...took) } : {}), copy: said.some((t) => t.name === 'copy') }
}
