// What the AI calls used, added up per agent and per job, and what's worth saying about it (Settings →
// Stats). Plain sums and rules: no AI reads it. The lines are lib/usage.py's.
import { shortDate } from '#/lib/dates'
export type UsageLine = {
  /** When it ended, epoch seconds. */
  t: number
  job: string | null
  agent: string | null
  kind: 'run' | 'reply' | 'chat' | 'draft'
  turns: number
  /** USD at API prices; null: it ended before saying. */
  cost: number | null
  engine?: string
  main?: string | null
  searches?: Record<string, number>
  models: Record<string, { cost: number; in?: number; out?: number; read?: number; write?: number }>
}
export type Named = { label: string; icon: string }
export type Names = { agents: Record<string, Named>; jobs: Record<string, Named> }

export const PERIODS = { '7': '7 days', '30': '30 days', all: 'All' }
export type Period = keyof typeof PERIODS

/** `runs`: a job's own; `replies`: my conversations, in its threads and DMs. */
type Sum = { cost: number; runs: number; runCost: number; replies: number; replyCost: number; unknown: number }
export type JobUsage = Sum & Named & { id: string; share: number; average: number | null; models: string[]; runModels: RunModels[]; says: string[] }
export type AgentUsage = Sum & Named & { id: string; share: number; jobs: JobUsage[]; says: string[] }
export type UsageReport = Sum & {
  /** The same days before, up to this time of day; null when the record doesn't go back that far. */
  before: number | null
  /** A bar each: a day, or a week (its first day) when there are many. */
  bars: { from: number; cost: number }[]
  weekly: boolean
  /** The first line there is, ms; null: none yet. */
  since: number | null
  runModels: RunModels[]
  agents: AgentUsage[]
  says: string[]
}

export const money = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)
export const percent = (share: number) => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`)
/** claude-opus-5-5 → Opus 5.5; another's stays as it is. */
export function modelName(id: string) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

const midnight = (t: number, days = 0) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + days)
  return d.getTime()
}
/** "22 Dec". */
export const dayOf = shortDate
const at = (l: Run) => l.t * 1000
const costOf = (lines: Run[]) => lines.reduce((n, l) => n + (l.cost ?? 0), 0)
const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length
const median = (ns: number[]) => {
  const s = [...ns].sort((a, b) => a - b)
  const i = s.length >> 1
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
}

function sum(lines: UsageLine[]): Sum {
  const runs = lines.filter((l) => l.kind === 'run')
  const replies = lines.filter((l) => l.kind !== 'run')
  return {
    cost: costOf(lines),
    runs: runs.length,
    runCost: costOf(runs),
    replies: replies.length,
    replyCost: costOf(replies),
    unknown: lines.filter((l) => l.cost === null).length,
  }
}

function groupBy<T>(lines: T[], key: (l: T) => string) {
  const out = new Map<string, T[]>()
  for (const l of lines) {
    const id = key(l)
    const group = out.get(id)
    if (group) group.push(l)
    else out.set(id, [l])
  }
  return [...out]
}

/** The models, the one that cost most first. */
function byModel(lines: UsageLine[]) {
  const out = new Map<string, number>()
  for (const l of lines) for (const [m, u] of Object.entries(l.models)) out.set(m, (out.get(m) ?? 0) + u.cost)
  return [...out].sort((a, b) => b[1] - a[1])
}

const known = (lines: UsageLine[]) => lines.filter((l): l is UsageLine & { cost: number } => l.cost !== null)

export type RunQuery = { job: string; agent?: string; from?: number }
export type Run = Pick<UsageLine, 't' | 'engine' | 'main' | 'searches' | 'turns' | 'cost' | 'models'>

export function runHistory(lines: UsageLine[], { job, agent, from }: RunQuery): Run[] {
  return lines
    .filter((l) => l.kind === 'run' && l.job === job && (agent === undefined || (l.agent ?? '') === agent) && (from === undefined || at(l) >= from))
    .sort((a, b) => b.t - a.t)
    // Keep session ids, cumulative usage and transcript filenames on the server.
    .map(({ t, engine, main, searches, turns, cost, models }) => ({ t, engine, main, searches, turns, cost, models }))
}

type ModelPart = { id: string; runs: number; cost: number; searches: number | null }
export type RunModels = {
  main: string | null
  ids: string[]
  first: number
  last: number
  runs: number
  cost: number | null
  average: number | null
  steps: number
  parts: ModelPart[]
}

// Group by the main model, including its helpers in the price of a run. For old logs
// without roles, keep combinations separate instead of guessing from the most expensive model.
export function runModels(lines: Run[]): RunModels[] {
  const runs = [...lines].sort((a, b) => b.t - a.t)
  return groupBy(runs, (l) => JSON.stringify(l.main || Object.keys(l.models).sort())).map(([, group]) => {
    const priced = group.filter((r) => r.cost !== null)
    const cost = priced.length ? costOf(priced) : null
    const main = group[0].main || null
    const parts = new Map<string, ModelPart>()
    for (const run of group) {
      for (const [id, usage] of Object.entries(run.models)) {
        const part = parts.get(id) ?? { id, runs: 0, cost: 0, searches: null }
        part.runs++
        part.cost += usage.cost
        const n = run.searches?.[id]
        if (typeof n === 'number') part.searches = (part.searches ?? 0) + n
        parts.set(id, part)
      }
    }
    const sorted = [...parts.values()].sort((a, b) => Number(b.id === main) - Number(a.id === main) || b.cost - a.cost)
    return {
      main,
      ids: main ? [main] : sorted.map((m) => m.id),
      parts: sorted,
      first: at(group.at(-1)!),
      last: at(group[0]),
      runs: group.length,
      cost,
      average: cost === null ? null : cost / priced.length,
      steps: group.reduce((n, r) => n + r.turns, 0) / group.length,
    }
  })
}

const RECENT = 3
function aboutJob(lines: UsageLine[], s: Sum) {
  const says: string[] = []
  const runs = known(lines.filter((l) => l.kind === 'run')).sort((a, b) => a.t - b.t)
  const costs = runs.map((r) => r.cost)
  if (runs.length >= RECENT * 2) {
    const last = mean(costs.slice(-RECENT))
    const earlier = mean(costs.slice(0, -RECENT))
    if (earlier > 0 && (last >= earlier * 1.3 || last <= earlier * 0.7))
      says.push(`Its last ${RECENT} runs averaged ${money(last)}, ${last > earlier ? 'up' : 'down'} from ${money(earlier)} before.`)
  }
  if (runs.length >= 4) {
    const top = runs.reduce((a, b) => (b.cost > a.cost ? b : a))
    const usual = median(costs)
    if (usual > 0 && top.cost >= usual * 1.5) says.push(`Its biggest run, on ${dayOf(at(top))}, used ${money(top.cost)} in ${top.turns} steps. Usually it’s ${money(usual)}.`)
  }
  if (s.runs && s.cost > 0 && s.replyCost / s.cost >= 0.3) says.push(`${percent(s.replyCost / s.cost)} of it is replies in its threads.`)
  return says
}

function aboutAgent(jobs: JobUsage[], s: Sum) {
  const says: string[] = []
  const own = jobs.filter((j) => j.runs && j.cost > 0)
  const [top] = own
  if (own.length >= 2 && top.share >= 0.6) says.push(`${top.label} is ${percent(top.share)} of it.`)
  else if (own.length >= 3) says.push(`It’s spread over ${own.length} jobs. The biggest, ${top.label}, is ${percent(top.share)}.`)
  if (own.length && s.replyCost / s.cost >= 0.3) says.push(`${percent(s.replyCost / s.cost)} of it is replies and chats, not its jobs’ runs.`)
  return says
}

function aboutAll(lines: UsageLine[], cost: number, before: number | null, agents: AgentUsage[], earlier: UsageLine[]) {
  const says: string[] = []
  if (before !== null && before > 0 && Math.abs(cost / before - 1) >= 0.25) {
    const was = new Map(groupBy(earlier, (l) => l.agent ?? '').map(([id, ls]) => [id, costOf(ls)]))
    const up = cost > before
    const grew = (a: AgentUsage) => (a.cost - (was.get(a.id) ?? 0)) * (up ? 1 : -1)
    const most = [...agents].sort((a, b) => grew(b) - grew(a)).at(0)
    says.push(`${up ? 'Up' : 'Down'} ${percent(Math.abs(cost / before - 1))} on the days before${most && grew(most) > 0 ? `, ${most.label} the most` : ''}.`)
  }
  const [top] = byModel(lines)
  const jobs = agents.flatMap((a) => a.jobs).filter((j) => j.runs)
  if (top && cost > 0 && top[1] / cost >= 0.7) {
    const biggest = jobs.filter((j) => j.models[0] === top[0] && j.runModels[0]?.ids.includes(top[0])).sort((a, b) => b.cost - a.cost).slice(0, 2)
    says.push(
      `${modelName(top[0])} is ${percent(top[1] / cost)} of it.${biggest.length ? ` To use less, try a smaller model first on ${biggest.map((j) => j.label).join(' or ')}.` : ''}`,
    )
  }
  const averages = jobs.filter((j) => j.runs >= RECENT && j.average)
  if (averages.length >= 3) {
    const dearest = averages.reduce((a, b) => (b.average! > a.average! ? b : a))
    const usual = median(averages.map((j) => j.average!))
    if (dearest.average! >= usual * 1.25) says.push(`${dearest.label} uses the most per run: ${money(dearest.average!)}, against ${money(usual)} for a typical job.`)
  }
  return says
}

const TOO_MANY_BARS = 31

export function usageReport(all: UsageLine[], names: Names, period: Period, now: number): UsageReport {
  const since = all.length ? Math.min(...all.map(at)) : null
  const days = period === 'all' ? Math.round((midnight(now) - midnight(since ?? now)) / 86_400_000) + 1 : Number(period)
  const from = midnight(now, 1 - days)
  const lines = all.filter((l) => at(l) >= from)
  const back = (t: number) => {
    const d = new Date(t)
    d.setDate(d.getDate() - days)
    return d.getTime()
  }
  const earlier = all.filter((l) => at(l) >= back(from) && at(l) < back(now))
  const before = period !== 'all' && since !== null && midnight(since) <= back(from) ? costOf(earlier) : null

  const weekly = days > TOO_MANY_BARS
  const step = weekly ? 7 : 1
  const bars: UsageReport['bars'] = []
  for (let i = 0; i < days; i += step) {
    const start = midnight(from, i)
    const end = midnight(from, i + step)
    bars.push({ from: start, cost: costOf(lines.filter((l) => at(l) >= start && at(l) < end)) })
  }

  const total = sum(lines)
  const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0)
  const agents = groupBy(lines, (l) => l.agent ?? '')
    .map(([id, own]): AgentUsage => {
      const s = sum(own)
      const jobs = groupBy(own, (l) => l.job ?? (l.kind === 'draft' ? ':draft' : ':chat'))
        .map(([job, ls]): JobUsage => {
          const js = sum(ls)
          const runs = known(ls.filter((l) => l.kind === 'run'))
          const named: Named =
            job === ':draft' ? { label: 'Drafts of jobs and agents', icon: '📝' } : job === ':chat' ? { label: 'Direct messages', icon: '💬' } : (names.jobs[job] ?? { label: job, icon: '' })
          return {
            ...js,
            ...named,
            id: job,
            share: share(js.cost, s.cost),
            average: runs.length ? costOf(runs) / runs.length : null,
            runModels: runModels(ls.filter((l) => l.kind === 'run')),
            models: byModel(ls).map(([m]) => m),
            says: aboutJob(ls, js),
          }
        })
        .sort((a, b) => b.cost - a.cost)
      const named = id ? (names.agents[id] ?? { label: id, icon: '' }) : { label: 'No agent', icon: '' }
      return { ...s, ...named, id, share: share(s.cost, total.cost), jobs, says: aboutAgent(jobs, s) }
    })
    .sort((a, b) => b.cost - a.cost)

  return { ...total, runModels: runModels(lines.filter((l) => l.kind === 'run')), before, bars, weekly, since, agents, says: aboutAll(lines, total.cost, before, agents, earlier) }
}
