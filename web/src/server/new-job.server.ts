// New job (routes/new-job.tsx, and Welcome's first job): the templates with their access in plain words
// (bin/job-info), a draft from a sentence (bin/job-draft: Claude with no tools picks a template and
// fills it in) and making the job (bin/job-new). Nothing is made until makeJob. Server only.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { clearJobsCache, listJobs } from '#/server/jobs.server'
import { CODE, ROOT } from '#/server/paths.server'
import type { Limits } from '#/server/agents.server'

const run = promisify(execFile)

export type Access = { text: string; wide: boolean }
export type JobTemplate = {
  name: string
  summary: string
  label: string
  icon: string
  schedule: string[]
  needsNotes: boolean
  access: Access[]
  wide: boolean
  /** The template has the web; accessNoWeb: its access for a job made without it (--no-web). */
  web: boolean
  accessNoWeb: Access[]
  /** Its [rules] (an agent's limits must hold them: bin/agent needs). */
  rules: Limits
}
/** A gallery idea (templates/gallery.toml, through bin/job-info --gallery): a template with its
 * instructions and times chosen; `ask` is the one question that makes it someone's ('' for none). */
export type Idea = {
  id: string
  title: string
  template: string
  icon: string
  label: string
  line: string
  schedule: string[]
  ask: string
  example: string
  instructions: string
  summary: string
  needsNotes: boolean
  access: Access[]
  wide: boolean
}
/** web: false when the job needs no web (bin/job-draft; never true for a template without it). */
export type Draft = {
  template: string | null
  label: string
  icon: string
  schedule: string[]
  instructions: string
  web: boolean
  /** When no template fits: a job of its own, its prompt and the rules it asks for (bin/job-draft). */
  custom: { prompt: string; rules: Limits } | null
  why: string
}
/** A job of my own (New job's "write it", or a custom draft): its prompt and rules; no prepare or after. */
export type CustomSpec = { label: string; icon: string; schedule: string[]; prompt: string; instructions: string; rules: Limits; agent?: string; widen?: boolean }
/** web: false makes it without the web, even if its template has it (bin/job-new --no-web); there's no
 * way to add it. Left out: as the template says. */
export type JobSpec = {
  template: string
  label: string
  icon: string
  schedule: string[]
  instructions: string
  web?: boolean
  agent?: string
  /** I confirmed adding to the agent's limits what this job needs (jobNeeds said what). */
  widen?: boolean
}

/** A bin/ command's output; its own message (stderr, a ✗ line) as the error. */
async function bin(cmd: string, args: string[], timeout: number) {
  try {
    return (await run(path.join(CODE, 'bin', cmd), args, { timeout, maxBuffer: 4 << 20 })).stdout
  } catch (e) {
    const out = (e as { stderr?: string; stdout?: string }).stderr || (e as { stdout?: string }).stdout
    throw new Error(out?.trim().replace(/^✗\s*/, '') || (e instanceof Error ? e.message : String(e)), { cause: e })
  }
}

export async function jobTemplates(): Promise<JobTemplate[]> {
  return JSON.parse(await bin('job-info', ['--templates'], 20_000)) as JobTemplate[]
}

export async function galleryIdeas(): Promise<Idea[]> {
  return JSON.parse(await bin('job-info', ['--gallery'], 20_000)) as Idea[]
}

/** Makes a job from a gallery idea and the answer to its question (bin/job-info --idea fills it in). */
export async function makeFromIdea(id: string, answer: string, agent?: string): Promise<{ name: string }> {
  const made = JSON.parse(await bin('job-info', ['--idea', id, answer.slice(0, 200)], 20_000)) as Omit<JobSpec, 'icon'> & { icon: string }
  return makeJob({ ...made, agent })
}

export async function draftJob(text: string, agent?: string): Promise<Draft> {
  const t = text.trim()
  if (!t) throw new Error('Say what it should do')
  return JSON.parse(await bin('job-draft', ['--agent', agentOf(agent), t.slice(0, 2000)], 200_000)) as Draft
}

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

const agentOf = (a?: string) => (a && /^[a-z0-9][a-z0-9-]{0,63}$/.test(a) ? a : 'assistant')

/** The rules a job from `template` gets (no web: --no-web). */
const rulesOf = (t: JobTemplate, web: boolean): Limits => ({ ...t.rules, web: t.rules.web && web })

/** What a job with these rules (a job of my own) needs past its agent's limits ([] if it fits). */
export async function customNeeds(rules: Limits, agent?: string): Promise<{ beyond: string[]; agent: string }> {
  const { limitsNeeded } = await import('#/server/agents.server')
  return limitsNeeded(agentOf(agent), rules)
}

/** A free name for a job: from its label (then -2…). */
async function freeName(base: string) {
  const { jobs } = await listJobs()
  const taken = new Set(jobs.map((x) => x.name))
  let name = base
  for (let i = 2; taken.has(name) || fs.existsSync(path.join(ROOT, 'jobs', name)); i++) name = `${base}-${i}`
  return name
}

/** Makes a job of my own (bin/job-new --blank with its rules and prompt; it checks them, and that they
 *  fit its agent's limits, which widen first only when I allowed it). */
export async function makeCustomJob(j: CustomSpec): Promise<{ name: string }> {
  const label = j.label.trim().slice(0, 60)
  if (!label) throw new Error('Give it a name')
  if (!j.prompt.trim()) throw new Error('Say what it does every run')
  const schedule = j.schedule.map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 4)
  if (!schedule.length) throw new Error('When should it run? Pick a time')
  if (j.widen) {
    const { widenAgent } = await import('#/server/agents.server')
    await widenAgent(agentOf(j.agent), j.rules)
  }
  const name = await freeName(slug(label) || 'job')
  const icon = [...j.icon.trim()].slice(0, 4).join('')
  const agent = agentOf(j.agent)
  await bin(
    'job-new',
    ['--blank', name, '--label', label, ...(icon ? ['--icon', icon] : []), ...(agent !== 'assistant' ? ['--agent', agent] : []),
      ...schedule.flatMap((s) => ['--when', s]), '--rules', JSON.stringify(j.rules), '--prompt', j.prompt.trim().slice(0, 8000)],
    30_000,
  )
  const text = j.instructions.trim().slice(0, 4000)
  if (text) fs.appendFileSync(path.join(ROOT, 'jobs', name, 'instructions.md'), `\n${text}\n`)
  clearJobsCache()
  void import('#/server/agents.server').then((m) => m.syncAgentAuthors()).catch(() => {})
  return { name }
}

/** What a job from this template needs past its agent's limits, in plain words ([] if it fits): New job
 *  asks before widening them (Nocha decisions, Agents: only I widen limits). */
export async function jobNeeds(template: string, web: boolean, agent?: string): Promise<{ beyond: string[]; agent: string }> {
  const t = (await jobTemplates()).find((x) => x.name === template)
  if (!t) throw new Error(`No template called ${template}`)
  const { limitsNeeded } = await import('#/server/agents.server')
  return limitsNeeded(agentOf(agent), rulesOf(t, web))
}

/** Makes the job (bin/job-new, which checks the schedule) with its standing instructions. Its name
 * (and channel) comes from the template and label: brief + "Berlin" → brief-berlin, then -2… */
export async function makeJob(j: JobSpec): Promise<{ name: string }> {
  const templates = await jobTemplates()
  const t = templates.find((x) => x.name === j.template)
  if (!t) throw new Error(`No template called ${j.template}`)
  const label = j.label.trim().slice(0, 60) || t.label
  const schedule = j.schedule.map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 4)
  if (!schedule.length) throw new Error('When should it run? Pick a time')
  const { jobs } = await listJobs()
  const taken = new Set(jobs.map((x) => x.name))
  const base = slug(`${t.name === slug(label) ? '' : t.name + '-'}${label}`) || t.name
  let name = base
  for (let i = 2; taken.has(name) || fs.existsSync(path.join(ROOT, 'jobs', name)); i++) name = `${base}-${i}`
  const icon = [...j.icon.trim()].slice(0, 4).join('')
  if (j.widen) {
    const { widenAgent } = await import('#/server/agents.server')
    await widenAgent(agentOf(j.agent), rulesOf(t, j.web !== false))
  }
  const agent = j.agent && /^[a-z0-9][a-z0-9-]{0,63}$/.test(j.agent) ? ['--agent', j.agent] : []
  await bin('job-new', [t.name, name, '--label', label, ...(icon ? ['--icon', icon] : []), ...agent, ...schedule.flatMap((s) => ['--when', s]), ...(j.web === false ? ['--no-web'] : [])], 30_000)
  const text = j.instructions.trim().slice(0, 4000)
  if (text) fs.appendFileSync(path.join(ROOT, 'jobs', name, 'instructions.md'), `\n${text}\n`)
  clearJobsCache()
  // Its posts are its agent's from the first one (agents.server.ts).
  void import('#/server/agents.server').then((m) => m.syncAgentAuthors()).catch(() => {})
  return { name }
}
