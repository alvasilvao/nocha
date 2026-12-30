// Settings → Stats, AI usage: what each call used, added up per agent and per job (lib/usage.ts).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { modelName, money, percent, runHistory, usageReport } from '#/lib/usage'
import type { UsageLine } from '#/lib/usage'
import { ROOT } from '#/server/paths.server'
import { usage, usageLines } from '#/server/usage.server'

const NOW = new Date(2026, 11, 26, 12).getTime()
const line = (daysAgo: number, cost: number | null, d: Partial<UsageLine> = {}): UsageLine => ({
  t: new Date(2026, 11, 26 - daysAgo, 6).getTime() / 1000,
  job: 'yoga',
  agent: 'tutor',
  kind: 'run',
  turns: 10,
  cost,
  models: cost === null ? {} : { 'claude-opus-5-5': { cost } },
  ...d,
})
const names = { agents: { tutor: { label: 'Tutor', icon: '🎓' } }, jobs: { yoga: { label: 'Yoga', icon: '🧘' } } }
const report = (lines: UsageLine[], period: '7' | '30' | 'all' = '7') => usageReport(lines, names, period, NOW)

describe('usage', () => {
  it('adds up per agent and, in each, per job; every call is in one of them', () => {
    const r = report([
      line(0, 3),
      line(1, 1, { kind: 'reply' }),
      line(1, 2, { job: 'rust' }),
      line(2, 1.5, { job: null, agent: 'assistant', kind: 'chat' }),
      line(2, 0.5, { job: null, agent: null, kind: 'draft' }),
      line(2, null),
    ])
    expect(r).toMatchObject({ cost: 8, runs: 3, replies: 3, unknown: 1 })
    expect(r.agents.map((a) => [a.label, a.cost, a.share])).toEqual([['Tutor', 6, 0.75], ['assistant', 1.5, 0.1875], ['No agent', 0.5, 0.0625]])
    expect(r.agents[0].jobs.map((j) => [j.label, j.cost, j.runs, j.replies, j.average])).toEqual([['Yoga', 4, 2, 1, 3], ['rust', 2, 1, 0, 2]])
    expect(r.agents[1].jobs.map((j) => j.label)).toEqual(['Direct messages'])
  })

  it('a period is its last days, today included, against as many before', () => {
    const lines = [line(0, 1), line(6, 1), line(7, 4), line(13, 4), line(14, 9)]
    const r = report(lines)
    expect([r.cost, r.before, r.bars.length]).toEqual([2, 8, 7])
    expect(r.bars.map((b) => b.cost)).toEqual([1, 0, 0, 0, 0, 0, 1])
    expect(r.says[0]).toBe('Down 75% on the days before, Tutor the most.')
    // Nothing to compare with when the record starts later than that.
    expect(report(lines.slice(0, 3)).before).toBeNull()
    expect(report(lines, 'all')).toMatchObject({ cost: 19, before: null, weekly: false })
  })

  it('a long time is by week, with nothing left out', () => {
    const r = report([line(0, 1), line(40, 2), line(99, 4)], 'all')
    expect([r.weekly, r.bars.length, r.bars.reduce((n, b) => n + b.cost, 0)]).toEqual([true, 15, 7])
  })

  it('says what stands out in a job, and nothing when nothing does', () => {
    const job = (costs: number[]) => report(costs.map((c, i) => line(costs.length - 1 - i, c))).agents[0].jobs[0].says
    expect(job([1, 1, 1, 1, 1, 1])).toEqual([])
    expect(job([1, 1, 1, 2, 2, 2])[0]).toBe('Its last 3 runs averaged $2.00, up from $1.00 before.')
    expect(job([1, 1, 5, 1])).toEqual([expect.stringMatching(/^Its biggest run, on 25 Dec( 2026)?, used \$5\.00 in 10 steps\. Usually it’s \$1\.00\.$/)])
    expect(report([line(0, 1), line(0, 1, { kind: 'reply' })]).agents[0].jobs[0].says).toEqual(['50% of it is replies in its threads.'])
  })

  it('says what an agent spends it on', () => {
    expect(report([line(0, 3), line(0, 1, { job: 'rust' })]).agents[0].says).toEqual(['Yoga is 75% of it.'])
    expect(report([line(0, 1), line(0, 1, { job: 'rust' })]).agents[0].says).toEqual([])
    expect(report([line(0, 3)]).agents[0].says).toEqual([])
  })

  it('an empty record is no usage, not an error', async () => {
    expect(await usage('7')).toMatchObject({ since: null, cost: 0, agents: [] })
    expect(report([])).toMatchObject({ since: null, says: [] })
  })

  it('reads the lines it can', async () => {
    fs.writeFileSync(path.join(ROOT, 'usage.jsonl'), '{"t": 1, "kind": "draft", "cost": 0.1}\nnot json\nnull\n{"t": 2')
    expect(await usageLines()).toEqual([{ t: 1, kind: 'draft', cost: 0.1, job: null, agent: null, turns: 0, models: {} }])
  })

  it('writes amounts and models as people read them', () => {
    expect([0, 0.004, 1.256].map(money)).toEqual(['$0.00', '<$0.01', '$1.26'])
    expect([0, 0.004, 0.334].map(percent)).toEqual(['0%', '<1%', '33%'])
    expect(['claude-opus-5-5', 'claude-haiku-4-5-20251001', 'claude-fable-6', 'gpt-x'].map(modelName)).toEqual(['Opus 5.5', 'Haiku 4.5', 'Fable 6', 'gpt-x'])
  })
})

it('compares model combinations by latest use without replies or double counting', () => {
  const job = report([
    line(3, 3, { models: { a: { cost: 2 }, b: { cost: 1 } } }),
    line(1, 1, { models: { gpt: { cost: 1 } } }),
    line(2, 5, { models: { b: { cost: 1 }, a: { cost: 4 } } }),
    line(0, 20, { kind: 'reply' }),
    line(4, null),
    line(8, 12),
  ]).agents[0].jobs[0]
  expect(job.runModels).toMatchObject([
    { ids: ['gpt'], runs: 1, cost: 1, average: 1 },
    { ids: ['a', 'b'], runs: 2, cost: 8, average: 4, first: line(3, 3).t * 1000, last: line(2, 5).t * 1000 },
    { ids: [], runs: 1, cost: null, average: null },
  ])
})

it('returns only run details, newest first, optionally scoped to the agent and period', () => {
  const lines = [
    line(10, 4), line(1, 3, { agent: 'other' }), line(0, 2, { job: 'rust' }),
    line(1, 5, { kind: 'reply' }), { ...line(0, null), session: 'private' }, line(2, 0),
  ]
  expect(runHistory(lines, { job: 'yoga' }).map((r) => r.cost)).toEqual([null, 3, 0, 4])
  const runs = runHistory(lines, { job: 'yoga', agent: 'tutor', from: line(2, 0).t * 1000 })
  expect(runs.map((r) => r.cost)).toEqual([null, 0])
  expect(runs[0]).not.toHaveProperty('session')
})

it('includes supporting costs once per run and attributes searches only where reported', () => {
  const r = report([
    line(0, 3, { main: 'gpt', models: { gpt: { cost: 3 } } }),
    line(1, 2, { main: 'opus', models: { opus: { cost: 2 } }, searches: { opus: 0 } }),
    line(2, 4, { main: 'opus', models: { opus: { cost: 1 }, haiku: { cost: 3 } }, searches: { opus: 0, haiku: 2 } }),
    line(0, 10, { kind: 'reply', main: 'opus', searches: { opus: 4 } }),
    line(0, 5, { job: 'rust', main: 'gpt', models: { gpt: { cost: 5 } } }),
  ])
  expect(r.runModels).toMatchObject([
    { main: 'gpt', runs: 2, cost: 8, parts: [{ searches: null }] },
    { main: 'opus', runs: 2, cost: 6, average: 3, parts: [
      { id: 'opus', runs: 2, cost: 3, searches: 0 }, { id: 'haiku', runs: 1, cost: 3, searches: 2 },
    ] },
  ])
  expect(r.agents[0].jobs[0].runModels[0]).toMatchObject({ main: 'gpt', runs: 1, cost: 3 })
})
