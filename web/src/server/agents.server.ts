// The Agents page: every agent (agents/<id>/ in the data folder, through bin/agent) with its jobs, each
// job's times and how its last run went (bin/nocha-runs), and the housekeeping for Settings. Changes go
// through bin/agent, which checks them with the job reader and commits them. Not agent.server.ts:
// that one asks an agent in its DM. Server only.
import type { Reach, Users } from '#/lib/reach'
import { binPath, runBin } from '#/server/bin.server'
import { reachOfRules } from '#/server/connectors.server'
import { db } from '#/server/db.server'
import { clearJobsCache, jobsToShow, listJobs } from '#/server/jobs.server'
import type { JobInfo } from '#/server/jobs.server'
import { renameJobFolder, renameTopicNotes } from '#/server/channel-folders.server'
import { showBotAs, showChannelAs } from '#/server/messages.server'
import { DM_PREFIX, agentOfDm, dmChannelOf } from '#/lib/dm'
import { listRuns } from '#/server/runs.server'
import type { RunRow } from '#/server/runs.server'

export type AgentInfo = {
  id: string
  label: string
  icon: string
  about: string
  /** The one that counts with the AI in use ('': the default), and all chosen, for other providers too. */
  model: string
  models: string[]
  /** The default agent (Nocha): new jobs go to it; it can't be deleted. */
  default: boolean
  /** Who it is (agents/<id>/soul.md): every run of its jobs reads it first. Words, not permissions. */
  soul: string
  /** What it can reach, in its DM and its jobs (agents/<id>/limits.toml); null when it doesn't read (limitsError says why). */
  limits: Limits | null
  limitsError: string
  /** Its limits in plain words; wide: reaches past a job's own folder (all your notes, any command). */
  limitsAccess: { text: string; wide: boolean }[]
  /** What its DM may reach (lib/access.py); null when its limits don't read. */
  dm: DmAccess | null
  jobs: string[]
}

/** An agent's DM: reads and writes in words ('' for no notes). kept: what its DM still goes by, from before
 *  it had all that the agent has: "notes" (without the web) or "web" (without all the notes); '' for nothing (AgentFields.dm). */
export type DmAccess = { web: boolean; all_notes: boolean; kept: string; reads: string; writes: string }

/** What each kind of run and conversation may reach, in words (lib/access.py SITUATIONS). */
export type Situation = { id: string; title: string; what: string; reads: string; web: string; writes: string; jobs: string }
export type Permissions = { rule: string; why: string; situations: Situation[]; gaps: string[]; agents: Pick<AgentInfo, 'id' | 'label' | 'icon' | 'default' | 'dm' | 'limitsError'>[] }

/** A job's [rules], or an agent's limits: the same keys (lib/permissions.py RULE_KEYS). */
export type Limits = { web: boolean; agents: boolean; shell: boolean; read: string[]; write: string[]; commands: string[]; calendar?: boolean; connectors?: string[] }

export type AgentJob = {
  name: string
  label: string
  icon: string
  /** Where it posts: its own channel, a thread under a note in another channel, or nowhere. */
  post: JobInfo['post']
  template: string | null
  /** As AgentInfo's; pinned: its job.toml says its engine, so its model is changed there. */
  model: string
  models: string[]
  pinned: boolean
  /** Its own standing instructions, and whether it has a prompt.md. */
  instructions: string
  ownPrompt: boolean
  schedule: string[]
  /** The time zone those are in, whatever Nocha's is; '' or not there (an offline copy from before): Nocha's. */
  timezone?: string
  paused: boolean
  /** "Daily 07:00", "off", "paused · daily 07:00". */
  when: string
  next: number | null
  last: number | null
  result: RunRow['result']
  log: string[]
  /** What it may do, in plain words; wide: reaches past the job (all your notes, any command). */
  access: { text: string; wide: boolean }[]
  /** The web and the connectors it may use. */
  reach: Reach
}

/** reach: what it can use, in its DM and its jobs. */
export type AgentCard = Omit<AgentInfo, 'jobs'> & { jobs: AgentJob[]; reach: Reach }

export type Housekeeping = Pick<RunRow, 'id' | 'description' | 'when' | 'next' | 'last' | 'result'> & { log: string[] }

const command = () => process.env.NOCHA_AGENT || binPath('agent')

const agentTool = (args: string[]) => runBin(command(), args, 30_000)

type AgentList = { agents: AgentInfo[]; errors: Record<string, string> } & Pick<Permissions, 'rule' | 'why' | 'situations' | 'gaps'>

export async function listAgentInfo(): Promise<AgentList> {
  return JSON.parse(await agentTool(['list'])) as AgentList
}

/** The Permissions page: the rule, each situation, and what each agent's DM really gets. */
export async function permissions(): Promise<Permissions> {
  const { rule, why, situations, gaps, agents } = await listAgentInfo()
  return {
    rule,
    why,
    situations,
    gaps,
    agents: agents.map(({ id, label, icon, default: isDefault, dm, limitsError }) => ({ id, label, icon, default: isDefault, dm, limitsError })),
  }
}

/** Every agent with its jobs (the default agent first), and what doesn't read, with why. */
export async function agentsPage(): Promise<{ agents: AgentCard[]; errors: Record<string, string> }> {
  const [{ agents, errors: agentErrors }, { jobs, errors: jobErrors }, rows] = await Promise.all([
    listAgentInfo(),
    jobsToShow(),
    listRuns([], { log: true }).catch(() => [] as RunRow[]),
  ])
  const byJob = new Map(rows.filter((r) => r.job).map((r) => [r.job!, r]))
  const jobByName = new Map(jobs.map((j) => [j.name, j]))
  const card = (a: AgentInfo): AgentCard => ({
    ...a,
    reach: reachOfRules([a.limits])[0],
    jobs: a.jobs
      .map((n) => jobByName.get(n))
      .filter((j): j is JobInfo => !!j)
      .map((j) => {
        const r = byJob.get(j.name)
        return {
          name: j.name,
          label: j.label,
          icon: j.icon,
          post: j.post,
          template: j.template,
          model: j.model ?? '',
          models: j.models ?? [],
          pinned: !!j.pinned,
          instructions: j.instructions,
          ownPrompt: !!j.files['prompt.md'],
          schedule: j.schedule,
          timezone: j.timezone ?? '',
          paused: j.paused,
          when: r?.when ?? (j.schedule.length ? j.schedule.join(' · ') : 'off'),
          next: r?.next ?? null,
          last: r?.last ?? null,
          result: r?.result ?? 'never',
          log: r?.log ?? [],
          access: j.access ?? [],
          reach: reachOfRules([j.rules])[0],
        }
      })
      .sort((x, y) => (x.next ?? Infinity) - (y.next ?? Infinity) || x.label.localeCompare(y.label)),
  })
  return { agents: agents.map(card), errors: { ...agentErrors, ...jobErrors } }
}

/** Who can use the web ('web'), and each connector by its id: for Settings → Connectors. */
export async function whoUses(): Promise<{ web: Users; connectors: Record<string, Users> }> {
  const [{ agents }, { jobs }] = await Promise.all([listAgentInfo(), listJobs()])
  const label = new Map(agents.map((a) => [a.id, a.label]))
  const users = (has: (r: { web: boolean; connectors?: string[] }) => boolean, dms: string[] = []): Users => ({
    jobs: jobs.filter((j) => has(j.rules)).map((j) => ({ name: j.name, label: j.label, icon: j.icon, agent: label.get(j.agent) ?? j.agent })),
    agents: agents.filter((a) => a.limits && has(a.limits)).map(({ id, label: l, icon }) => ({ id, label: l, icon })),
    dms,
  })
  const ids = new Set([...jobs.map((j) => j.rules), ...agents.map((a) => a.limits)].flatMap((r) => r?.connectors ?? []))
  return {
    web: users((r) => r.web, agents.filter((a) => a.dm?.web).map((a) => a.label)),
    connectors: Object.fromEntries([...ids].map((id) => [id, users((r) => !!r.connectors?.includes(id))])),
  }
}

/** The housekeeping (posting results, committing the notes, the backup): Settings → Housekeeping. */
export async function housekeeping(): Promise<Housekeeping[]> {
  const rows = await listRuns([], { log: true })
  return rows
    .filter((r) => !r.job)
    .map((r) => ({ id: r.id, description: r.description, when: r.when, next: r.next, last: r.last, result: r.result, log: r.log ?? [] }))
}

// Nitro bundles the background plugin and the sidebar separately. Share the job-to-DM
// mapping across both copies in this process, just like the database and event bus.
const g = globalThis as { __nochaJobDms?: Record<string, string>; __nochaArchiving?: Promise<void>; __nochaAgentDms?: Record<string, DmAccess | null> }
/** What each agent's DM may reach, by its channel, as of the last sync. */
export const agentDms = (): Record<string, DmAccess | null | undefined> => g.__nochaAgentDms ?? {}
export const jobAuthorDms = (): Record<string, string> => g.__nochaJobDms ?? {}

/** Every job's posts and answers shown as its agent now, and its channel told who posts in it; and
 *  a DM channel for every agent (lib/dm.ts), shown as it, its answers too. A deleted agent's DM goes
 *  when nothing was said in it and no project has it; else it stays, as the agent was. So does that of an
 *  agent whose files don't read: it's still there. */
export async function syncAgentAuthors() {
  clearJobsCache()
  const [{ agents, errors }, { jobs }] = await Promise.all([listAgentInfo(), listJobs()])
  const byId = new Map(agents.map((a) => [a.id, a]))
  const next = new Map<string, string>()
  const setBot = db.prepare('UPDATE channels SET bot_label = ?, bot_icon = ? WHERE id = ?')
  db.transaction(() => {
    for (const j of jobs) {
      const a = byId.get(j.agent)
      if (!a) continue
      next.set(j.name, dmChannelOf(a.id))
      setBot.run(a.label, a.icon, j.name)
      showBotAs(j.name, a.label, a.icon)
    }
    const makeDm = db.prepare(
      `INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    )
    // The channel's own too, which notifications, Catch up and Threads say.
    const setDm = db.prepare('UPDATE channels SET label = ?, icon = ? WHERE id = ?')
    const dms = new Set<string>(Object.keys(errors).map(dmChannelOf))
    for (const a of agents) {
      const id = dmChannelOf(a.id)
      dms.add(id)
      makeDm.run(id, id, a.icon, a.label, Date.now())
      setBot.run(a.label, a.icon, id)
      setDm.run(a.label, a.icon, id)
      showBotAs(id, a.label, a.icon)
    }
    const gone = db
      .prepare(`SELECT id FROM channels c WHERE id LIKE ? AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.channel_id = c.id)
                  AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.channel = c.id)`)
      .all(`${DM_PREFIX}%`) as { id: string }[]
    for (const { id } of gone) {
      if (dms.has(id)) continue
      db.prepare('DELETE FROM reads WHERE channel_id = ?').run(id)
      db.prepare(`DELETE FROM stars WHERE kind = 'channel' AND ref = ?`).run(id)
      db.prepare('DELETE FROM saved WHERE channel_id = ?').run(id)
      db.prepare('DELETE FROM channels WHERE id = ?').run(id)
    }
  })()
  g.__nochaJobDms = Object.fromEntries(next)
  g.__nochaAgentDms = Object.fromEntries(agents.map((a) => [dmChannelOf(a.id), a.dm]))
  // One at a time: two would each take a new job for theirs to pause.
  await (g.__nochaArchiving = (g.__nochaArchiving ?? Promise.resolve()).then(pauseArchivedJobs).catch((e) => console.error('Jobs of archived projects:', e)))
}

/** projects.archived_jobs: the jobs archiving paused, and all it has seen. known is null in one written before it was kept (a list of those paused). */
export function archivedJobs(saved: string): { paused: string[]; known: string[] | null } {
  const v = JSON.parse(saved) as string[] | { paused: string[]; known: string[] }
  return Array.isArray(v) ? { paused: v, known: null } : v
}

/** Jobs an archived project's agent got since (made, moved to it, or readable again) wait for the project too.
 *  One it had before is left as it is: I may have resumed it. */
async function pauseArchivedJobs() {
  const rows = db.prepare('SELECT id, channel, archived_jobs AS saved FROM projects WHERE archived_jobs IS NOT NULL').all() as { id: number; channel: string; saved: string }[]
  if (!rows.length) return
  clearJobsCache()
  const { jobs } = await listJobs()
  for (const { id, channel, saved } of rows) {
    const { paused, known } = archivedJobs(saved)
    const its = jobs.filter((j) => j.agent === agentOfDm(channel))
    const fresh = known ? its.filter((j) => !known.includes(j.name)) : []
    if (known && !fresh.length) continue
    const now: string[] = []
    const seen = known ? fresh.filter((j) => j.paused).map((j) => j.name) : its.map((j) => j.name)
    for (const j of fresh) {
      if (j.paused) continue
      try {
        await agentTool(['pause', j.name])
        now.push(j.name)
      } catch (e) {
        console.error(`Pausing ${j.name}, of an archived project:`, e) // tried again at the next sync
      }
    }
    const next = JSON.stringify({ paused: [...new Set([...paused, ...now])], known: [...(known ?? paused), ...seen, ...now] })
    // Restored or deleted meanwhile: they run.
    if (!db.prepare('UPDATE projects SET archived_jobs = ? WHERE id = ? AND archived_jobs = ?').run(next, id, saved).changes)
      for (const name of now) await agentTool(['resume', name])
    if (now.length) clearJobsCache()
  }
}

export type AgentFields = { label?: string; icon?: string; about?: string; soul?: string; model?: string; dm?: string; limits?: Limits; /** A project's folder that moves: its jobs' rules follow it. */ moved?: { from: string; to: string }; /** A deleted agent's id, for a new one to have its name and DM. */ id?: string }

const fieldArgs = (f: AgentFields) => [
  ...(['label', 'icon', 'about', 'soul', 'model', 'dm'] as const).flatMap((k) => (f[k] === undefined ? [] : [`--${k}`, f[k]])),
  ...(f.limits ? ['--limits', JSON.stringify(f.limits)] : []),
  ...(f.id ? ['--id', f.id] : []),
  ...(f.moved ? ['--folder', f.moved.from, '--folder-to', f.moved.to] : []),
]

/** What `rules` ask for past an agent's limits, in plain words ([] if they fit); agent null: past a
 *  new agent's limits (the web and its jobs' own folders). For the Agents page's and New job's "this
 *  needs more" before anything is widened. */
export async function limitsNeeded(agent: string | null, rules: Limits): Promise<{ beyond: string[]; agent: string }> {
  return JSON.parse(await agentTool(['needs', agent ?? '-', '--rules', JSON.stringify(rules)])) as { beyond: string[]; agent: string }
}

/** What an agent's jobs would go without under new limits, in plain words. One without rules of its own follows the agent, and isn't said. */
export async function jobsLose(agent: string, limits: Limits): Promise<{ label: string; what: string[] }[]> {
  return (JSON.parse(await agentTool(['loses', agent, '--limits', JSON.stringify(limits)])) as { loses: { label: string; what: string[] }[] }).loses
}

/** Adds to an agent's limits what `rules` need (after I confirmed it in plain words). */
export const widenAgent = (agent: string, rules: Limits) =>
  changed(agentTool(['widen', agent, '--rules', JSON.stringify(rules)]).then((o) => JSON.parse(o) as { added: string[] }))

const changed = async <T>(p: Promise<T>) => {
  const out = await p
  await syncAgentAuthors()
  return out
}

export const newAgent = (f: AgentFields) => changed(agentTool(['new', ...fieldArgs(f)]).then((o) => JSON.parse(o) as { id: string }))
export const editAgent = (id: string, f: AgentFields) => changed(agentTool(['edit', id, ...fieldArgs(f)]).then((out) => JSON.parse(out) as { id: string }))
export const deleteAgent = (id: string) => changed(agentTool(['delete', id]).then((o) => JSON.parse(o) as { moved: string[] }))
export const moveJob = (job: string, agent: string) => changed(agentTool(['move', job, agent]).then((o) => ({ job, agent, held: (JSON.parse(o) as { held: string[] }).held })))
export const pauseJob = (job: string, paused: boolean) =>
  changed(agentTool([paused ? 'pause' : 'resume', job]).then(() => ({ job, paused })))
export type JobFields = { label?: string; icon?: string; instructions?: string; prompt?: string; model?: string }

type Edited = { name: string; label: string; icon: string; channelName: string }
const jobEdit = async (job: string, f: JobFields, ...flags: string[]) => {
  const fields = (['label', 'icon', 'instructions', 'prompt', 'model'] as const).flatMap((k) => (f[k] === undefined ? [] : [`--${k}`, f[k]]))
  return JSON.parse(await agentTool(['job-edit', job, ...fields, ...flags])) as Edited
}

/** A study topic's notes go by its name: renamed with it, or neither is. */
async function editTopic(job: string, from: string, f: JobFields) {
  // Everything checked before a note moves.
  await jobEdit(job, f, '--check')
  const to = f.label!.trim().replace(/\s+/g, ' ')
  renameTopicNotes(job, from, to)
  try {
    return await jobEdit(job, f, '--moves-notes')
  } catch (e) {
    renameTopicNotes(job, to, from)
    throw e
  }
}

async function edit(job: string, f: JobFields) {
  clearJobsCache()
  const now = (await listJobs()).jobs.find((j) => j.name === job)
  const label = f.label?.trim().replace(/\s+/g, ' ')
  if (now?.template === 'study' && label && label !== now.label) return editTopic(job, now.label, f)
  const out = await jobEdit(job, f)
  // The job is renamed either way: a folder that can't move keeps its name. (A study topic's is Study/'s.)
  if (now?.template !== 'study')
    try {
      renameJobFolder(job, out.label)
    } catch (e) {
      console.error(`rename ${job}'s folder:`, e)
    }
  return out
}

export const editJob = (job: string, f: JobFields) =>
  changed(
    edit(job, f).then((out) => {
      showChannelAs(job, { name: out.channelName, label: out.label, icon: out.icon })
      return out
    }),
  )
export const deleteJob = (job: string) => changed(agentTool(['job-delete', job]).then((o) => JSON.parse(o) as { kept: string }))
/** `timezone`: the job's own ('': Nocha's); left as it is when not given. */
export const scheduleJob = (job: string, times: string[], timezone?: string) =>
  changed(
    agentTool(['schedule', job, ...times]).then(async (o) => {
      if (timezone !== undefined) await agentTool(['timezone', job, ...(timezone ? [timezone] : [])])
      return JSON.parse(o) as { schedule: string[] }
    }),
  )
