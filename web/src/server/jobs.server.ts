// The jobs, as lib/jobs.py reads them (job.toml, or an old job's files): asked of bin/job-config, so
// the job format has one reader. Used by the About panel (channel-about.server.ts) and the Schedule
// page (agents.server.ts). JOB_CONFIG: the command (the deploy's trial and the tests set it; else
// bin/job-config in the code). It reads the jobs in the data folder (NOCHA_HOME) and the vault in NOTES_DIR, as we do.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { CODE } from '#/server/paths.server'

const run = promisify(execFile)

export type JobRules = {
  web: boolean
  agents: boolean
  shell: boolean
  read: string[]
  write: string[]
  commands: string[]
}

export type JobInfo = {
  name: string
  label: string
  icon: string
  channelName: string
  /** The agent it belongs to (agents/<id>/; 'assistant', the default, when job.toml names none). */
  agent: string
  /** Its times are kept but it doesn't run on them. */
  paused: boolean
  schedule: string[]
  post: { kind: 'channel' | 'none' } | { kind: 'thread'; channel: string; under: string }
  template: string | null
  /** What its runs may do (job.toml's [rules]). */
  rules: JobRules
  /** What a reply may change: its own prompt.md and instructions.md, and job.toml (only its schedule). */
  editable: string[]
  /** Where its prompt and scripts come from: its own folder (template null) or its template; null: none. */
  files: Record<'prompt.md' | 'prepare' | 'after', { path: string; template: string | null } | null>
  /** Its own standing instructions (instructions.md, comments aside), added to the prompt. */
  instructions: string
  /** What it may do, in plain words (lib/jobs.py access); wide: reaches past the job. */
  access?: { text: string; wide: boolean }[]
}

const command = () => process.env.JOB_CONFIG || path.join(CODE, 'bin', 'job-config')

let cache: { at: number; value: Promise<{ jobs: JobInfo[]; errors: Record<string, string> }> } | null = null

/** Every job (and the ones that don't read, with why). Asked at most once a few seconds. */
export function listJobs(): Promise<{ jobs: JobInfo[]; errors: Record<string, string> }> {
  if (cache && Date.now() - cache.at < 5000) return cache.value
  const value = run(command(), ['--all'], { timeout: 10_000, maxBuffer: 4 << 20 })
    .then(({ stdout }) => JSON.parse(stdout) as { jobs: JobInfo[]; errors: Record<string, string> })
    .catch((e: unknown) => ({ jobs: [], errors: { '*': e instanceof Error ? e.message : String(e) } }))
  cache = { at: Date.now(), value }
  return value
}

/** Tests: forget the last answer. */
export const clearJobsCache = () => {
  cache = null
}

export async function jobsByName() {
  return new Map((await listJobs()).jobs.map((j) => [j.name, j]))
}
