// Settings → Housekeeping: what Nocha itself runs on a schedule (posting results, committing the notes,
// the nightly backup: lib/scheduler.py's TASKS), with how each last went and its log. Loaded when
// the section is opened. Failures also go to #alerts. Jobs are on the Agents page.
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getHousekeeping } from '#/functions/agents'
import type { Housekeeping as Row } from '#/functions/agents'
import { fromNow, whenAt } from '#/lib/dates'
import { cn } from '#/lib/utils'

const RESULT: Record<Row['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-emerald-500', text: 'OK' },
  failed: { dot: 'bg-red-500', text: 'Failed' },
  running: { dot: 'bg-amber-500 animate-pulse', text: 'Running' },
  limit: { dot: 'bg-amber-500', text: 'Waiting for usage limit' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}

export function Housekeeping() {
  const [data, setData] = useState<{ rows: Row[] | { error: string }; now: number } | null>(null)
  useEffect(() => {
    const load = () => getHousekeeping().then(setData, (e) => setData({ rows: { error: String(e) }, now: Date.now() }))
    void load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [])
  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>
  if ('error' in data.rows) return <p className="text-sm text-red-600 dark:text-red-400">Couldn't read them: {data.rows.error}</p>
  return (
    <ul className="max-w-2xl divide-y rounded-xl border bg-card">
      {data.rows.map((r) => (
        <Item key={r.id} r={r} now={data.now} />
      ))}
    </ul>
  )
}

function Item({ r, now }: { r: Row; now: number }) {
  const [open, setOpen] = useState(false)
  const res = RESULT[r.result]
  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', res.dot)} title={res.text} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{r.description || r.id}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
            <code>{r.id}</code>
            <span>
              Next: {r.next ? `${whenAt(r.next, now)} (${fromNow(r.next, now)})` : '—'}
            </span>
            <span>
              Last: {r.last ? `${whenAt(r.last, now)} · ` : ''}
              <span className={cn(r.result === 'failed' && 'font-medium text-red-600 dark:text-red-400')}>{res.text}</span>
            </span>
          </span>
        </span>
        <ChevronRight className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <pre className="mx-3 mb-3 max-h-72 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug break-words whitespace-pre-wrap">
          {r.log.length ? r.log.join('\n') : 'No log lines.'}
        </pre>
      )}
    </li>
  )
}
