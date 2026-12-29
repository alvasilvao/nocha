// "About this channel": who posts in it, when, and what Claude may do there, read from what decides it
// (nothing of its own to keep in step):
// - the jobs, as lib/jobs.py reads them (jobs.server.ts): a job whose `post` is "channel" posts its
//   results in the channel named after it; one whose `post` is { thread = <channel>, under = <note> }
//   puts its last words in a thread there (bin/job-session);
// - when: their schedule, and the next and last run (bin/nocha-runs);
// - a scheduled run's rules: job.toml's [rules] (places, in plain words);
// - a reply's rules: the same for every job (bin/bot-reply): the job's own prompt.md, instructions.md and
//   schedule when I ask, and in the notes what the vault's rules allow (~/notes/.claude/).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { listAgentInfo } from '#/server/agents.server'
import { stmt } from '#/server/db.server'
import { jobsToShow } from '#/server/jobs.server'
import type { JobInfo, JobRules } from '#/server/jobs.server'
import { NOTES_DIR } from '#/server/notes.server'
import { listRuns } from '#/server/runs.server'
import { agentOfDm, dmChannelOf } from '#/lib/dm'
import { soonest } from '#/lib/next-run'

/** A permission list in plain words. */
export type RuleSummary = {
  web: boolean
  /** May start helper agents. */
  agents?: boolean
  /** Any command (shell = true), else only `commands`. */
  anyCommand?: boolean
  /** Given today's calendar events (calendar = true). */
  calendar?: boolean
  reads: string[]
  writes: string[]
  /** What the deny rules keep from writes, inside what writes allows. */
  except: string[]
  commands: string[]
}

export type ChannelJob = {
  job: string
  label: string
  /** posts: its results are this channel's posts; thread: its last words go in the thread of a note's post here. */
  how: 'posts' | 'thread'
  /** For how=thread: under which note, e.g. Daily/{date}. */
  under: string | null
  timer: { when: string[]; next: number | null; last: number | null; result: 'success' | 'failed' | 'limit' | 'running' | 'never'; enabled: boolean } | null
  /** A scheduled run's rules (job.toml): it follows them and writes only to its places (the OS enforces it). */
  runRules: RuleSummary
  /** What a reply in its thread may change in the job, when I ask (bin/bot-reply). */
  replyFiles: string[]
}

export type ChannelAbout = {
  /** jobs: posted by jobs; agent: a DM with an agent (lib/dm.ts); notes: just my notes (a folder I tagged, the Journal without jobs…). */
  kind: 'jobs' | 'agent' | 'notes'
  folder: string | null
  jobs: ChannelJob[]
  /** What any conversation (a thread reply, a DM) may do in the notes. */
  vaultRules: RuleSummary
}


function read(file: string) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** A folder's allow and deny lists: .claude/settings.json and settings.local.json, merged (as claude_run.folder_rules). */
function folderRules(folder: string) {
  const allow: string[] = []
  const deny: string[] = []
  for (const name of ['settings.json', 'settings.local.json']) {
    const text = read(path.join(folder, '.claude', name))
    if (!text) continue
    try {
      const perms = (JSON.parse(text) as { permissions?: { allow?: string[]; deny?: string[] } }).permissions ?? {}
      allow.push(...(perms.allow ?? []))
      deny.push(...(perms.deny ?? []))
    } catch {
      // a broken file: Claude can't read it either
    }
  }
  return { allow, deny }
}

/**
 * A rule's path, for people: ./** in the folder → "its folder" (or "your notes" in the vault),
 * ./data/** → "data/", //…/notes/Study/** → "notes: Study/", //…/nocha/x → "x".
 */
function placeOf(p: string, folder: string, vault: string, self: string) {
  const abs = p.startsWith('//') ? p.slice(1) : p.startsWith('./') ? path.join(folder, p.slice(2)) : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p
  const clean = abs.replace(/\/\*\*$/, '').replace(/\/\*$/, '')
  const rel = (base: string) => {
    const r = path.relative(base, clean)
    return r === '' ? '' : r.startsWith('..') || path.isAbsolute(r) ? null : r
  }
  const tidy = (r: string) => r.replace(/^\*\*\//, 'any ').replace(/\/?\*\*$/, '') + (abs.endsWith('**') && !r.includes('*') ? '/' : '')
  const inFolder = rel(folder)
  if (inFolder !== null && folder !== vault) return inFolder === '' ? self : tidy(inFolder)
  const inVault = rel(vault)
  if (inVault !== null) return inVault === '' ? 'your notes' : `notes: ${tidy(inVault)}`
  return clean.replace(os.homedir(), '~')
}

/** "Bash(/…/bin/note --day:*)" → "note --day"; "Bash(cargo test:*)" → "cargo test". */
function commandOf(inner: string) {
  const [cmd, ...args] = inner.replace(/:\*$/, '').replace(/\s\*$/, '').trim().split(/\s+/)
  return [path.basename(cmd), ...args].join(' ')
}

/** A permission list in plain words. Rules are resolved against folder (where the run is); vault names the notes. */
export function describeRules(allow: string[], deny: string[], folder: string, vault = NOTES_DIR, self = 'its folder'): RuleSummary {
  const out: RuleSummary = { web: false, reads: [], writes: [], except: [], commands: [] }
  const add = (list: string[], v: string) => {
    if (!list.includes(v)) list.push(v)
  }
  for (const rule of allow) {
    const m = /^(\w+)(?:\((.*)\))?$/s.exec(rule.trim())
    if (!m) continue
    const [, tool, inner] = m
    if (tool === 'WebSearch' || tool === 'WebFetch') out.web = true
    else if (tool === 'Bash' && inner) add(out.commands, commandOf(inner))
    else if (tool === 'Read' && inner) add(out.reads, placeOf(inner, folder, vault, self))
    else if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool) && inner) add(out.writes, placeOf(inner, folder, vault, self))
  }
  for (const rule of deny) {
    const m = /^(Edit|Write)\((.*)\)$/s.exec(rule.trim())
    if (m) add(out.except, placeOf(m[2], folder, vault, self).replace(/^notes: /, ''))
  }
  return out
}

/** A job's place in plain words: job → its folder, job:data → data/, notes → your notes, notes:Study → notes: Study/. */
function placeWords(place: string) {
  const [base, sub] = place.split(':', 2) as [string, string | undefined]
  if (base === 'job') return sub ? `${sub.replace(/\/$/, '')}/` : 'its folder'
  if (base === 'notes') return sub ? `notes: ${sub.replace(/\/$/, '')}/` : 'your notes'
  return place
}

/** A job's [rules] in plain words. */
function describeJobRules(r: JobRules): RuleSummary {
  return {
    web: r.web,
    agents: r.agents,
    anyCommand: r.shell,
    calendar: r.calendar,
    reads: r.read.map(placeWords),
    writes: r.write.map(placeWords),
    except: [],
    commands: r.shell ? [] : r.commands,
  }
}

/** The jobs behind a channel: those that post their results in it, and those that reply under its notes. */
function channelJobs(all: JobInfo[], channelId: string) {
  const out: { job: JobInfo; how: ChannelJob['how']; under: string | null }[] = []
  for (const job of all) {
    if (job.post.kind === 'channel' && job.name === channelId) out.push({ job, how: 'posts', under: null })
    if (job.post.kind === 'thread' && job.post.channel === channelId) out.push({ job, how: 'thread', under: job.post.under })
  }
  return out
}

/** Next and last run of these jobs, from one bin/nocha-runs call (no logs: those are the Schedule page's). */
async function jobTimers(jobs: string[], schedules: Map<string, string[]>) {
  const out = new Map<string, NonNullable<ChannelJob['timer']>>()
  if (!jobs.length) return out
  try {
    for (const r of await listRuns(jobs)) {
      if (!r.job) continue
      out.set(r.job, { when: schedules.get(r.job) ?? [], next: r.next, last: r.last, result: r.result, enabled: r.enabled })
    }
  } catch {
    // nothing scheduled here (tests, another machine): the panel shows job.toml's schedule only
  }
  return out
}

// Each channel's next run as last asked for: asking runs commands, and the channel's page doesn't wait for them.
const nextRuns = new Map<string, number | null>()

/** When a job of the channel runs next, as last known; null: none, not known yet, or it's past. */
export function nextRunOf(channelId: string): number | null {
  const next = nextRuns.get(channelId) ?? null
  return next !== null && next > Date.now() ? next : null
}

export async function channelAbout(channelId: string): Promise<ChannelAbout | null> {
  const about = await askAbout(channelId)
  nextRuns.set(channelId, about && soonest(about))
  return about
}

async function askAbout(channelId: string): Promise<ChannelAbout | null> {
  const row = stmt('SELECT id, folder FROM channels WHERE id = ?').get(channelId) as { id: string; folder: string | null } | undefined
  if (!row) return null
  const vault = folderRules(NOTES_DIR)
  const vaultRules = describeRules(vault.allow, vault.deny, NOTES_DIR)
  if (agentOfDm(channelId) !== null) return { kind: 'agent', folder: row.folder, jobs: [], vaultRules }
  const found = channelJobs((await jobsToShow()).jobs, channelId)
  const names = [...new Set(found.map((f) => f.job.name))]
  const timers = await jobTimers(names, new Map(found.map((f) => [f.job.name, f.job.schedule])))
  const jobs = found.map(({ job, how, under }): ChannelJob => ({
    job: job.name,
    label: `${job.icon} ${job.label}`,
    how,
    under,
    timer:
      timers.get(job.name) ?? (job.schedule.length ? { when: job.schedule, next: null, last: null, result: 'never', enabled: false } : null),
    runRules: describeJobRules(job.rules),
    replyFiles: job.editable,
  }))
  return { kind: jobs.length ? 'jobs' : 'notes', folder: row.folder, jobs, vaultRules }
}

/** Who works in a channel: its jobs (as the About panel has them) and the agents they belong to; in a DM, its agent. */
export type ChannelWorkers = {
  agents: { id: string; label: string; icon: string }[]
  jobs: { name: string; label: string; icon: string }[]
}

/** Every channel's workers, by channel id; a channel nobody works in isn't there. */
export async function channelWorkers(): Promise<Record<string, ChannelWorkers>> {
  // The agents don't read: the jobs are still worth showing.
  const [{ jobs }, agents] = await Promise.all([jobsToShow(), listAgentInfo().then((l) => l.agents, () => [])])
  const pick = ({ id, label, icon }: (typeof agents)[number]) => ({ id, label, icon })
  const out: Record<string, ChannelWorkers> = {}
  for (const id of stmt('SELECT id FROM channels', true).all() as string[]) {
    const found = channelJobs(jobs, id).map((f) => f.job)
    const theirs = agents.filter((a) => dmChannelOf(a.id) === id || found.some((j) => j.agent === a.id))
    if (found.length || theirs.length) out[id] = { agents: theirs.map(pick), jobs: found.map(({ name, label, icon }) => ({ name, label, icon })) }
  }
  return out
}
