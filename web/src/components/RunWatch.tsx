// A job's run, started here and watched as it goes (state and last log lines from its run record):
// New job's first run. Run it now → Running… → Done, open its channel, or why it failed.
import { Link } from '@tanstack/react-router'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '#/components/ui/button'
import { getRunProgress, startFirstRun } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'

/** A job's run, started here and watched as it goes. autoStart: it starts by itself as soon as it can
 * (an idea just added; or Claude was signed in after). */
export function RunWatch({
  job,
  channel = job,
  canRun,
  autoStart = false,
  notReady = <>Not signed in: <Link to="/settings/{-$section}" params={{ section: 'ai' }} className="text-primary underline">Settings → AI</Link>.</>,
}: {
  job: string
  /** Where it posts, if not a channel of its own. */
  channel?: string
  canRun: boolean
  autoStart?: boolean
  notReady?: ReactNode
}) {
  const [state, setState] = useState<'idle' | 'starting' | 'running' | 'success' | 'failed' | 'limit'>('idle')
  const [log, setLog] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (state !== 'running') return
    const t = setInterval(async () => {
      const p = await getRunProgress({ data: job }).catch(() => null)
      if (!p) return
      setLog(p.log)
      if (p.result === 'success' || p.result === 'failed' || p.result === 'limit') setState(p.result)
    }, 2000)
    return () => clearInterval(t)
  }, [state, job])

  const started = useRef(false)
  const start = async () => {
    started.current = true
    setState('starting')
    setError(null)
    try {
      await startFirstRun({ data: job })
      setState('running')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setState('idle')
    }
  }

  useEffect(() => {
    if (autoStart && canRun && !started.current) void start()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it first can
  }, [autoStart, canRun])

  return (
    <div className="space-y-2">
      {state === 'idle' && (
        <>
          {!canRun && <p className="text-muted-foreground">{notReady}</p>}
          <Button size="sm" onClick={start} disabled={!canRun}>
            Run it now
          </Button>
        </>
      )}
      {(state === 'starting' || state === 'running') && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Running: it’s on it (a minute or a few).
        </p>
      )}
      {state === 'success' && (
        <p className="flex items-center gap-2">
          <Check className="size-4 text-success" /> Done.{' '}
          <Link {...channelLink(channel)} className="text-primary underline">
            Open its channel
          </Link>
        </p>
      )}
      {state === 'limit' && (
        <p className="text-warning-text">The usage limit is reached. Nothing is wrong: it runs by itself when the limit resets.</p>
      )}
      {state === 'failed' && (
        <p className="text-destructive">
          It failed: the log below says why (also in #alerts). Fix it, then run it again from its channel with /run {job}.
        </p>
      )}
      {error && <p className="text-destructive">{error}</p>}
      {log.length > 0 && (
        <pre className="max-h-56 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug whitespace-pre-wrap break-words">
          {log.map((l) => l.replace(/^\S+ /, '')).join('\n')}
        </pre>
      )}
    </div>
  )
}
