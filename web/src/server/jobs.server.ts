// The jobs, as lib/jobs.py reads them (job.toml, or an old job's files): asked of bin/job-config, so
// the job format has one reader. Used by the About panel (channel-about.server.ts) and the Schedule
// page (agents.server.ts). JOB_CONFIG: the command (the deploy's trial and the tests set it; else
// bin/job-config in the code). It reads the jobs in the data folder (NOCHA_HOME) and the vault in NOTES_DIR, as we do.
import { binPath, runBin } from '#/server/bin.server'

export type JobRules = {
  web: boolean
  agents: boolean
  shell: boolean
  read: string[]
  write: string[]
  commands: string[]
  calendar?: boolean
  connectors?: string[]
}

export type JobInfo = {
  name: string
  label: string
  icon: string
  channelName: string
  /** The agent it belongs to (agents/<id>/; 'nocha', the default, when job.toml names none). */
  agent: string
  /** Its times are kept but it doesn't run on them. */
  paused: boolean
  schedule: string[]
  /** The time zone those are in; '' or not there: Nocha's. */
  timezone?: string
  post: { kind: 'channel' | 'none' } | { kind: 'thread'; channel: string; under: string }
  template: string | null
  /** Its own model that counts now, all chosen for it, and whether its engine is its own (lib/jobs.py describe). */
  model?: string
  models?: string[]
  pinned?: boolean
  /** What its runs may do (job.toml's [rules]). */
  rules: JobRules
  /** What a reply may change: its own prompt.md and instructions.md, and job.toml (only its schedule). */
  editable: string[]
  /** Where its prompt and scripts come from: its own folder (template null) or its template; null: none. */
  files: Record<'prompt.md' | 'prepare' | 'after', { path: string } | null>
  /** Its own standing instructions (instructions.md, comments aside), added to the prompt. */
  instructions: string
  /** What it may do, in plain words (lib/permissions.py access); wide: reaches past the job. */
  access?: { text: string; wide: boolean }[]
}

const command = () => process.env.JOB_CONFIG || binPath('job-config')

let cache: { at: number; value: Promise<{ jobs: JobInfo[]; errors: Record<string, string> }> } | null = null

/** Every job (and the ones that don't read, with why). Asked at most once a few seconds. Throws when they can't be
 *  asked: that isn't having no jobs, which what's made or answered from this would take it for. */
export function listJobs(): Promise<{ jobs: JobInfo[]; errors: Record<string, string> }> {
  if (cache && Date.now() - cache.at < 5000) return cache.value
  const value = runBin(command(), ['--all'], 10_000).then((stdout) => JSON.parse(stdout) as { jobs: JobInfo[]; errors: Record<string, string> })
  const mine = (cache = { at: Date.now(), value })
  value.catch(() => {
    if (cache === mine) cache = null // asked again the next time
  })
  return value
}

/** The same only to show them: none, with why under `*`, when they can't be asked. Never to decide by. */
export const jobsToShow = (): ReturnType<typeof listJobs> =>
  listJobs().catch((e: unknown) => ({ jobs: [], errors: { '*': e instanceof Error ? e.message : String(e) } }))

/** Tests: forget the last answer. */
export const clearJobsCache = () => {
  cache = null
}

/** To show their names and settings (jobsToShow). */
export async function jobsByName() {
  return new Map((await jobsToShow()).jobs.map((j) => [j.name, j]))
}
