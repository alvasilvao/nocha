import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { ChevronRight, Plus, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { toast } from 'sonner'
import { runJobNow } from '#/functions/commands'
import { getSchedule, getTimerDetail } from '#/functions/schedule'
import type { TimerDetail, TimerRow } from '#/functions/schedule'
import { cn } from '#/lib/utils'
import { fromNow, whenAt } from '#/lib/dates'

// What runs on a schedule: the jobs and the housekeeping (nocha-sync, notes-commit, nocha-backup), soonest
// first, with how the last run went; opened, one shows its log, its prompt (a job's prompt, its own
// or its template's, and its instructions.md) and its schedule (job.toml's).
// Read only, but Run now: a job's time is changed in its job.toml (or by asking in a thread).
export const Route = createFileRoute('/schedule')({
  loader: () => getSchedule(),
  head: () => ({ meta: [{ title: 'Schedule · Nocha' }] }),
  component: SchedulePage,
})

function SchedulePage() {
  const { timers, now: loadedAt } = Route.useLoaderData()
  const router = useRouter()
  const [now, setNow] = useState(loadedAt)
  // Countdowns move on their own; the data reloads every minute.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 15_000)
    const reload = setInterval(() => router.invalidate(), 60_000)
    return () => {
      clearInterval(tick)
      clearInterval(reload)
    }
  }, [router])

  return (
    <div>
      <PaneHeader title="Schedule" icon={<IconTile icon="⏰" size="sm" />}>
        <Button asChild size="sm" variant="outline" className="h-7">
          <Link to="/new-job" search={{ what: undefined }}>
            <Plus /> New job
          </Link>
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Reload" onClick={() => router.invalidate()}>
          <RotateCw />
        </Button>
      </PaneHeader>
      <div className="space-y-6 px-3 pt-3 pb-[30vh]">
        <section>
          <h2 className="px-1 pb-1.5 text-sm font-medium text-muted-foreground">Timers</h2>
          {'error' in timers ? (
            <Empty>Couldn't read the timers: {timers.error}</Empty>
          ) : timers.length === 0 ? (
            <Empty>No timers.</Empty>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {timers.map((t) => (
                <TimerItem key={t.id} t={t} now={now} />
              ))}
            </ul>
          )}
        </section>

      </div>
    </div>
  )
}

const RESULT: Record<TimerRow['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-emerald-500', text: 'OK' },
  failed: { dot: 'bg-red-500', text: 'Failed' },
  running: { dot: 'bg-amber-500 animate-pulse', text: 'Running' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}

function TimerItem({ t, now }: { t: TimerRow; now: number }) {
  const [open, setOpen] = useState(false)
  const r = RESULT[t.result]
  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', r.dot)} title={r.text} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate font-medium">{t.label ?? t.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{t.when}</span>
            {!t.enabled && <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">disabled</span>}
          </span>
          <span className="block truncate text-sm text-muted-foreground">{t.description}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
            <span>
              Next: {t.next ? <span className="text-foreground">{whenAt(t.next, now)}</span> : '—'}
              {t.next && ` (${fromNow(t.next, now)})`}
            </span>
            <span>
              Last: {t.last ? `${whenAt(t.last, now)} · ` : ''}
              <span className={cn(t.result === 'failed' && 'font-medium text-red-600 dark:text-red-400')}>{r.text}</span>
            </span>
          </span>
        </span>
        <ChevronRight className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3">
          <div className="flex flex-wrap items-center gap-x-4 text-xs text-muted-foreground">
            <code>{t.id}</code>
            {t.channel && t.result !== 'running' && <RunNow job={t.channel} />}
            {t.channel && (
              <Link to="/c/$channel" params={{ channel: t.channel }} className="underline underline-offset-4 hover:text-foreground">
                Open #{t.channel}
              </Link>
            )}
          </div>
          <TimerTabs t={t} />
        </div>
      )}
    </li>
  )
}

/** Starts a job now, as /run does; the row shows it running at the next reload. */
function RunNow({ job }: { job: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-6 px-2 text-xs"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          const r = await runJobNow({ data: job })
          toast(`Started ${r.label}: it posts in #${r.channel} when it’s done`)
          setTimeout(() => void router.invalidate(), 1500)
        } catch (e) {
          toast.error(e instanceof Error ? e.message : String(e))
        } finally {
          setBusy(false)
        }
      }}
    >
      Run now
    </Button>
  )
}

type Tab = 'log' | 'prompt' | 'schedule'

const PRE = 'max-h-72 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug whitespace-pre-wrap break-words'

/** Log, Prompt and Schedule of an opened timer; prompt and schedule load on first open. */
function TimerTabs({ t }: { t: TimerRow }) {
  const [tab, setTab] = useState<Tab>('log')
  const [detail, setDetail] = useState<TimerDetail | { error: string } | null>(null)
  useEffect(() => {
    if (tab === 'log' || detail) return
    getTimerDetail({ data: t.id }).then(setDetail, (e) => setDetail({ error: e instanceof Error ? e.message : String(e) }))
  }, [tab, detail, t.id])
  const tabs: [Tab, string][] = [
    ['log', 'Log'],
    ...(t.channel ? ([['prompt', 'Prompt']] as [Tab, string][]) : []),
    ['schedule', 'Schedule'],
  ]
  return (
    <div className="space-y-2">
      <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn('rounded-md px-2.5 py-1', tab === k ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'log' ? (
        <pre className={PRE}>{t.log.length ? t.log.join('\n') : 'No log lines.'}</pre>
      ) : !detail ? (
        <p className="px-1 text-xs text-muted-foreground">Loading…</p>
      ) : 'error' in detail ? (
        <p className="px-1 text-xs text-red-600 dark:text-red-400">Couldn't load it: {detail.error}</p>
      ) : tab === 'prompt' ? (
        detail.prompt.length === 0 ? (
          <p className="px-1 text-xs text-muted-foreground">No prompt.md.</p>
        ) : (
          detail.prompt.map((f) => (
            <div key={f.file} className="space-y-1">
              <div className="px-1 text-xs text-muted-foreground">
                <code>{f.file}</code>
                {f.shared && (
                  <>
                    {' '}
                    · shared, from <code>{f.shared}</code>
                  </>
                )}
              </div>
              <pre className={PRE}>{f.text.trim() || '(empty)'}</pre>
            </div>
          ))
        )
      ) : (
        <ScheduleDetail t={t} d={detail} />
      )}
    </div>
  )
}

function ScheduleDetail({ t, d }: { t: TimerRow; d: TimerDetail }) {
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex gap-3">
      <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1 break-words">{v}</dd>
    </div>
  )
  return (
    <dl className="space-y-1.5 rounded-lg bg-muted p-2 text-xs">
      {row('When', t.when)}
      {d.schedule &&
        row(
          'File',
          <>
            <code>
              jobs/{t.channel}/{d.scheduleFile ?? 'job.toml'}
            </code>
            :{' '}
            {d.schedule.length ? d.schedule.map((l) => <code key={l} className="mr-2">{l}</code>) : <span className="text-muted-foreground">empty</span>}
          </>,
        )}
      {d.command && row('Runs', <code>{d.command.replace(/\/home\/[^/]+\//g, '~/')}</code>)}
      {row('Status', t.enabled ? 'Enabled' : 'Disabled')}
      {d.schedule && (
        <p className="pt-1 text-muted-foreground">
          To change it, edit <code>job.toml</code>&apos;s <code>schedule</code> (or ask in a
          thread); the scheduler picks it up within a minute.
        </p>
      )}
    </dl>
  )
}
