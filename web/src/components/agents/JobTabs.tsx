// A job's last run and its prompt, in two tabs.
import { useEffect, useState } from 'react'
import type { AgentJob } from '#/functions/agents'
import { getTimerDetail } from '#/functions/schedule'
import type { TimerDetail } from '#/functions/schedule'
import { errorText } from '#/lib/errors'
import { cn } from '#/lib/utils'

type Tab = 'log' | 'prompt'

const PRE = 'max-h-72 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug whitespace-pre-wrap break-words'

/** Its last run's log, and its prompt (its own or its template's, and its instructions), loaded when opened. */
export function JobTabs({ j }: { j: AgentJob }) {
  const [tab, setTab] = useState<Tab>('log')
  const [detail, setDetail] = useState<TimerDetail | { error: string } | null>(null)
  useEffect(() => {
    if (tab === 'log' || detail) return
    getTimerDetail({ data: j.name }).then(setDetail, (e) => setDetail({ error: errorText(e) }))
  }, [tab, detail, j.name])
  return (
    <div className="space-y-2">
      <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
        {(
          [
            ['log', 'Last run'],
            ['prompt', 'Prompt'],
          ] as [Tab, string][]
        ).map(([k, label]) => (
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
        <pre className={PRE}>{j.log.length ? j.log.join('\n') : 'No log lines.'}</pre>
      ) : !detail ? (
        <p className="px-1 text-xs text-muted-foreground">Loading…</p>
      ) : 'error' in detail ? (
        <p className="px-1 text-xs text-destructive">Couldn't load it: {detail.error}</p>
      ) : detail.prompt.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">No prompt.md.</p>
      ) : (
        <>
          {detail.prompt.map((f) => (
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
          ))}
          <p className="px-1 text-xs text-muted-foreground">To change what it does, ask in a thread under one of its posts, or in its agent's DM.</p>
        </>
      )}
    </div>
  )
}
