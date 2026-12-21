// What runs on a schedule, and starting a job now, asked of bin/nocha-runs (lib/runs.py: bin/nocha-scheduler
// schedules, bin/run-record records): Nocha reads no schedule or run record itself. Server only.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { CODE } from '#/server/paths.server'

const run = promisify(execFile)

const command = () => process.env.NOCHA_RUNS || path.join(CODE, 'bin', 'nocha-runs')

export type RunRow = {
  /** The backend's own name for it (a timer unit today): what log and detail take. */
  id: string
  /** The job's name, or null for housekeeping (nocha-sync, notes-commit…). */
  job: string | null
  name: string
  description: string
  /** "Daily 22:00", "Every 2min". */
  when: string
  /** The backend's schedule lines, as it reads them (OnCalendar=… today). */
  schedule: string[]
  command: string | null
  /** Epoch ms (bin/nocha-runs says seconds: listRuns turns them into ms, as every page's dates are). */
  next: number | null
  last: number | null
  result: 'success' | 'failed' | 'running' | 'never'
  enabled: boolean
  log?: string[]
}

async function nochaRuns(args: string[], timeout = 15_000) {
  try {
    return (await run(command(), args, { timeout, maxBuffer: 8 << 20 })).stdout
  } catch (e) {
    const err = (e as { stderr?: string }).stderr?.trim()
    throw new Error(err ? err.replace(/^nocha-runs: /, '') : e instanceof Error ? e.message : String(e), { cause: e })
  }
}

/** Every scheduled thing, or those ids or job names; with `log`, the last lines of each one's log. */
export async function listRuns(ids: string[] = [], opts: { log?: boolean } = {}): Promise<RunRow[]> {
  const rows = JSON.parse(await nochaRuns(['list', ...(opts.log ? ['--log'] : []), ...ids])) as RunRow[]
  const ms = (t: number | null) => (t == null ? null : t * 1000)
  return rows.map((r) => ({ ...r, next: ms(r.next), last: ms(r.last) }))
}

/** Planned job runs from `fromMs` to `toMs`. */
export async function plannedRuns(fromMs: number, toMs: number): Promise<{ job: string; at: number }[]> {
  const out = JSON.parse(await nochaRuns(['times', String(Math.floor(fromMs / 1000)), String(Math.ceil(toMs / 1000))])) as {
    job: string
    at: number
  }[]
  return out.map((r) => ({ job: r.job, at: r.at * 1000 }))
}

/** Starts a job now, in the background, as its schedule would. */
export async function startJob(job: string) {
  await nochaRuns(['start', job])
}
