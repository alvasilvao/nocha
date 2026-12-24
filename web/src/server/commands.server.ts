// What slash commands need from the server (lib/commands.ts, components/slash.ts): /run starts a job
// now, as `bin/nocha-runs start <name>` does by hand (docs/writing-a-job.md). Server only.
import { listJobs } from './jobs.server'
import { replyCommand } from './paths.server'
import { startJob } from './runs.server'

export type Starter = (job: string) => Promise<unknown>

/** Jobs by name and label, for /run's menu. */
export async function jobNames() {
  return (await listJobs()).jobs.map((j) => ({ name: j.name, label: `${j.icon} ${j.label}` }))
}

/**
 * Starts a job by its name (or its label, any case): it runs in the background and posts as it
 * would on its timer. Only a job the job reader knows; never a unit name from the page.
 */
export async function runJob(wanted: string, start: Starter = startJob) {
  if (replyCommand() === null) throw new Error('Nothing runs jobs here (nocha.toml’s reply is off)')
  const w = wanted.trim().replace(/^#/, '').toLowerCase()
  if (!w) throw new Error('Which job? /run <job>')
  const { jobs } = await listJobs()
  const job = jobs.find((j) => j.name.toLowerCase() === w || j.label.toLowerCase() === w || (j.post.kind !== 'general' && j.channelName.toLowerCase() === w))
  if (!job) throw new Error(`No job called “${wanted.trim()}”. Jobs: ${jobs.map((j) => j.name).join(', ') || 'none'}`)
  await start(job.name)
  return { name: job.name, label: `${job.icon} ${job.label}`, channel: job.channelName }
}
