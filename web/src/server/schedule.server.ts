// What runs on a schedule: the jobs and the housekeeping, as bin/nocha-runs says (runs.server.ts).
// Read only: Nocha only shows them.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '#/server/db.server'
import { jobsByName } from '#/server/jobs.server'
import type { JobInfo } from '#/server/jobs.server'
import { listRuns } from '#/server/runs.server'

export type TimerRow = {
  /** bin/nocha-runs' id for it: what timerDetail takes. */
  id: string
  name: string
  label: string | null
  channel: string | null
  description: string
  when: string
  next: number | null
  last: number | null
  result: 'success' | 'failed' | 'running' | 'never'
  enabled: boolean
  log: string[]
}

/** Everything that runs on a schedule (soonest first), with its log's last lines. */
export async function listTimers(): Promise<TimerRow[]> {
  const [rows, jobs] = await Promise.all([listRuns([], { log: true }), jobsByName()])
  const labelOf = (j: JobInfo | undefined) => (j ? `${j.icon} ${j.label}` : null)
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    label: r.job ? labelOf(jobs.get(r.job)) : null,
    channel: r.job,
    description: r.description,
    when: r.when,
    next: r.next,
    last: r.last,
    result: r.result,
    enabled: r.enabled,
    log: r.log ?? [],
  }))
}

export type TimerDetail = {
  /** The job's prompt (its own or its template's), then its instructions.md if it says anything; empty for a timer that isn't a job. */
  prompt: { file: string; shared: string | null; text: string }[]
  /** The job's times (job.toml's schedule, or an old job's schedule file); null for a timer that isn't a job. */
  schedule: string[] | null
  /** Where they're set: job.toml, or schedule (an old job). */
  scheduleFile: string | null
  /** What it runs. */
  command: string | null
}

const ID = /^[\w@.-]+$/

/** What a scheduled thing runs and when: the job's prompt and schedule. */
export async function timerDetail(id: string): Promise<TimerDetail> {
  if (!ID.test(id)) throw new Error(`Not a scheduled run: ${id}`)
  const row = (await listRuns([id]))[0]
  if (!row) throw new Error(`Nothing scheduled called ${id}`)
  const job = row.job
  const dir = job ? path.join(ROOT, 'jobs', job) : null
  if (dir && path.dirname(dir) !== path.join(ROOT, 'jobs')) throw new Error(`Not a job: ${job}`)

  const prompt: TimerDetail['prompt'] = []
  let schedule: string[] | null = null
  let scheduleFile: string | null = null
  if (dir) {
    const info = job ? (await jobsByName()).get(job) : undefined
    // Its prompt (its own, or its template's: shared), then its own standing instructions.
    const own = info?.files['prompt.md']
    if (own) {
      try {
        const text = fs.readFileSync(own.path, 'utf8')
        prompt.push({ file: 'prompt.md', shared: own.template ? `templates/${own.template}/prompt.md` : null, text })
      } catch {
        // gone meanwhile
      }
    }
    if (info?.instructions) prompt.push({ file: 'instructions.md', shared: null, text: info.instructions })
    schedule = info?.schedule ?? []
    scheduleFile = 'job.toml'
  }

  return { prompt, schedule, scheduleFile, command: row.command }
}
