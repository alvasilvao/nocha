// Settings → Stats, AI usage: what the agents' calls used, per agent and, in each, per job, with what's
// worth saying about it (lib/usage.ts). Loaded when the section is opened.
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { RunStats } from '#/components/RunStats'
import { RunHistory } from '#/components/RunHistory'
import { SmallTabs } from '#/components/SmallTabs'
import { Body, Group } from '#/components/settings/parts'
import { getUsage } from '#/functions/usage'
import { errorText } from '#/lib/errors'
import { PERIODS, dayOf, modelName, money, percent } from '#/lib/usage'
import type { AgentUsage, JobUsage, Period, UsageReport } from '#/lib/usage'
import { cn } from '#/lib/utils'

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

export function Usage() {
  const [period, setPeriod] = useState<Period>('7')
  const [data, setData] = useState<UsageReport | { error: string } | null>(null)
  useEffect(() => {
    let old = false
    getUsage({ data: period }).then(
      (d) => !old && setData(d),
      (e) => !old && setData({ error: errorText(e) }),
    )
    return () => {
      old = true
    }
  }, [period])

  if (!data) return <p className="text-sm text-muted-foreground">Adding up…</p>
  if ('error' in data) return <p className="text-sm text-destructive">Couldn’t add up the AI usage: {data.error}</p>
  if (data.since === null)
    return (
      <Group title="AI usage">
        <Body className="text-muted-foreground">Nothing yet. It fills in as your agents work.</Body>
      </Group>
    )
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-medium">AI usage</h4>
        <SmallTabs label="Period" tabs={PERIODS} value={period} onPick={setPeriod} />
      </div>
      <Group
        bare
        note="What these calls would cost at API prices. On a subscription you don’t pay this: they count towards its limits."
      >
        <div className="rounded-xl border bg-card text-sm">
          <Total r={data} />
        </div>
        {data.agents.length > 0 && (
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {data.agents.map((a) => (
              <Agent key={a.id} a={a} from={data.bars[0].from} />
            ))}
          </ul>
        )}
      </Group>
    </div>
  )
}

function change(now: number, before: number) {
  const by = now / before - 1
  return Math.abs(by) < 0.05 ? 'about the same as the days before' : `${percent(Math.abs(by))} ${by > 0 ? 'more' : 'less'} than the days before`
}

function Total({ r }: { r: UsageReport }) {
  const most = Math.max(...r.bars.map((b) => b.cost))
  return (
    <Body>
      <div>
        <div className="text-lg font-semibold tabular-nums">{money(r.cost)}</div>
        <div className="text-xs text-muted-foreground">
          {[counts(r), r.before ? change(r.cost, r.before) : `since ${dayOf(Math.max(r.since!, r.bars[0].from))}`].join(' · ')}
        </div>
      </div>
      {most > 0 && (
        <div>
          <div role="img" aria-label={`${r.weekly ? 'Per week' : 'Per day'}: ${r.bars.map((b) => `${dayOf(b.from)} ${money(b.cost)}`).join(', ')}`} className="flex h-16 items-end gap-0.5">
            {r.bars.map((b) => (
              <div key={b.from} title={`${r.weekly ? 'Week of ' : ''}${dayOf(b.from)}: ${money(b.cost)}`} className="flex h-full min-w-0 flex-1 items-end">
                <div className={cn('w-full rounded-t-sm', b.cost ? 'min-h-0.5 bg-primary/70' : 'h-px bg-border')} style={b.cost ? { height: `${(b.cost / most) * 100}%` } : undefined} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{dayOf(r.bars[0].from)}</span>
            {r.bars.length > 1 && <span>{r.weekly ? `Week of ${dayOf(r.bars.at(-1)!.from)}` : 'Today'}</span>}
          </div>
        </div>
      )}
      <Says says={r.says} />
      <RunStats groups={r.runModels} />
    </Body>
  )
}

const counts = (s: { runs: number; replies: number; unknown: number }) =>
  [s.runs && count(s.runs, 'run', 'runs'), s.replies && count(s.replies, 'reply', 'replies'), s.unknown && `${s.unknown} not reported`].filter(Boolean).join(' · ') || 'No runs'

function Says({ says }: { says: string[] }) {
  if (!says.length) return null
  return (
    <ul className="list-disc space-y-1 pl-4 marker:text-muted-foreground">
      {says.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  )
}

/** A row that opens: its name, its share of what it's in, and what it used. */
function Line({ of, hint, inner, children }: { of: AgentUsage | JobUsage; hint: string; inner?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn('flex w-full items-center gap-3 py-2.5 pr-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', inner ? 'pl-9' : 'pl-3')}
      >
        <span aria-hidden className="w-5 shrink-0 text-center"><AgentIcon icon={of.icon} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{of.label}</span>
          <span className="block text-xs text-muted-foreground tabular-nums wrap-anywhere">{hint}</span>
          <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
            <span className={cn('block h-full rounded-full', inner ? 'bg-primary/40' : 'bg-primary/70')} style={{ width: `${of.share * 100}%` }} />
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block font-medium">{percent(of.share)}</span>
          <span className="block text-xs text-muted-foreground">{money(of.cost)}</span>
        </span>
        <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && children}
    </li>
  )
}

function jobHint(j: JobUsage) {
  const latest = j.runModels[0]?.ids.map(modelName).join(' + ')
  return [counts(j), j.average !== null && `${money(j.average)} a run`, latest && `Latest: ${latest}`].filter(Boolean).join(' · ')
}

function Agent({ a, from }: { a: AgentUsage; from: number }) {
  return (
    <Line of={a} hint={counts(a)}>
      {a.says.length > 0 && (
        <div className="pr-3 pb-3 pl-11">
          <Says says={a.says} />
        </div>
      )}
      <ul className="divide-y border-t bg-muted/30">
        {a.jobs.map((j) => (
          <Line key={j.id} of={j} inner hint={jobHint(j)}>
            <div className="space-y-2 pr-3 pb-3 pl-17">
              <p className="text-xs text-muted-foreground">
                {[
                  j.runs && `Runs ${money(j.runCost)}`,
                  j.replies && `Replies ${money(j.replyCost)}`,
                  j.models.length && j.models.map(modelName).join(', '),
                ].filter(Boolean).join(' · ')}
              </p>
              <Says says={j.says} />
              {j.runs > 0 && <JobRuns key={from} job={j} agent={a.id} from={from} />}
            </div>
          </Line>
        ))}
      </ul>
    </Line>
  )
}

function JobRuns({ job, agent, from }: { job: JobUsage; agent: string; from: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2 text-xs tabular-nums">
      <RunStats groups={job.runModels} />
      <button type="button" aria-expanded={open} className="py-1 font-medium underline underline-offset-4" onClick={() => setOpen(!open)}>
        {open ? 'Hide run history' : 'Show run history'}
      </button>
      {open && <RunHistory job={job.id} agent={agent} from={from} />}
    </div>
  )
}
