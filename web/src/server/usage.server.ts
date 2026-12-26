// Settings → Stats, AI usage: the data folder's usage.jsonl (lib/usage.py writes it), added up. Server only.
import fs from 'node:fs/promises'
import path from 'node:path'
import { usageReport } from '#/lib/usage'
import type { Named, Period, UsageLine, UsageReport } from '#/lib/usage'
import { listAgentInfo } from '#/server/agents.server'
import { listJobs } from '#/server/jobs.server'
import { ROOT } from '#/server/paths.server'

/** Every line that reads. None yet: the file isn't there. */
export async function usageLines(): Promise<UsageLine[]> {
  const text = await fs.readFile(path.join(ROOT, 'usage.jsonl'), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return ''
    throw e
  })
  return text.split('\n').flatMap((line) => {
    try {
      const d = JSON.parse(line) as UsageLine | null
      return d && typeof d.t === 'number' && typeof d.kind === 'string' ? [{ ...d, job: d.job ?? null, agent: d.agent ?? null, cost: d.cost ?? null, turns: d.turns ?? 0, models: d.models ?? {} }] : []
    } catch {
      return []
    }
  })
}

const named = <T extends Named>(list: T[], id: (x: T) => string) =>
  Object.fromEntries(list.map((x) => [id(x), { label: x.label, icon: x.icon }]))

export async function usage(period: Period, now = Date.now()): Promise<UsageReport> {
  // A name that can't be read shows as its id.
  const [lines, agents, jobs] = await Promise.all([
    usageLines(),
    listAgentInfo().then((l) => named(l.agents, (a) => a.id), () => ({})),
    listJobs().then((l) => named(l.jobs, (j) => j.name), () => ({})),
  ])
  return usageReport(lines, { agents, jobs }, period, now)
}
