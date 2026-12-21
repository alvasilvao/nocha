// Settings → Updates: whether there's a new version of Nocha, what's in it, and updating to it. The work is
// done by the helper on Nocha's computer (bin/nocha-helper); without it, this says how to do it there.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { checkForUpdate, getUpdate, startUpdate } from '#/functions/update'
import type { UpdateState } from '#/functions/update'
import { hasUnsavedDraft } from '#/lib/build'
import { failed } from '#/lib/notice'

const quoted = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

function Command({ code, run }: { code: string | null; run: string }) {
  const command = `${code ? `cd ${quoted(code)} && ` : ''}${run}`
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{command}</code>
      <CopyButton text={command} label="Copy command" />
    </div>
  )
}

export function Updates() {
  const router = useRouter()
  const [s, setS] = useState<UpdateState | null>(null)
  const [away, setAway] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const updating = useRef(false)

  const load = async () => {
    try {
      const next = await getUpdate()
      // It was switched while this page was open: the new version's page, from here on.
      if (updating.current && next.run?.state !== 'updating') {
        updating.current = false
        if (next.run?.state === 'done' && !hasUnsavedDraft()) return location.reload()
        void router.invalidate()
      }
      updating.current = next.run?.state === 'updating'
      setAway(false)
      setS(next)
    } catch (e) {
      if (!updating.current) return failed(e)
      // Away while it switches. Back, but not to this page's (older) questions: load the new one.
      setAway(true)
      const back = await fetch('/api/health').then((r) => r.ok, () => false)
      if (back && !hasUnsavedDraft()) location.reload()
    } finally {
      setTick((n) => n + 1)
    }
  }
  useEffect(() => void load(), [])

  const waiting = s?.run?.state === 'updating' || !!s?.checking
  useEffect(() => {
    const t = setTimeout(() => void load(), waiting ? 2000 : 30_000)
    return () => clearTimeout(t)
  }, [tick, waiting])

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
      await load()
    }
  }

  if (!s) return <p className="text-sm text-muted-foreground">Looking…</p>
  if (!s.helper && s.run?.state !== 'updating')
    return (
      <div className="space-y-3 text-sm">
        <p>To check for updates and install them from here, turn on Nocha’s helper, once, on the computer Nocha runs on:</p>
        <Command code={s.code} run="bin/nocha helper on" />
        <p className="text-muted-foreground">Or update there by hand:</p>
        <Command code={s.code} run="git pull && bin/nocha update" />
      </div>
    )

  const a = s.available
  if (s.run?.state === 'updating')
    return (
      <div className="space-y-1 text-sm" role="status">
        <p className="flex items-center gap-2 font-medium">
          <LoaderCircle className="size-4 animate-spin" />
          {away ? 'Switching: Nocha is away for a moment' : s.run.step}
        </p>
        <p className="text-muted-foreground">You can keep using Nocha. If the new version doesn’t work, it goes back to this one.</p>
      </div>
    )

  return (
    <div className="space-y-4 text-sm">
      {s.run?.state === 'failed' && a && (
        <div className="space-y-1 rounded-lg border border-destructive/40 px-3 py-2">
          <p className="font-medium">The last update didn’t go in{s.run.at ? ` (${s.run.at})` : ''}</p>
          <p className="break-words text-muted-foreground">{s.run.problem}</p>
          <p className="text-xs text-muted-foreground">
            The whole log is <code>state/update/update.log</code> in the data folder.
          </p>
        </div>
      )}
      {a ? (
        <div className="space-y-2">
          <p className="font-medium">{a.release ? `Nocha ${a.release} is out` : 'There’s a new version'}</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {a.changes.map((c, i) => (
              <li key={i} className="break-words">{c}</li>
            ))}
            {a.count > a.changes.length && <li className="text-muted-foreground">and {a.count - a.changes.length} more</li>}
          </ul>
          {s.blocked && <p className="text-muted-foreground">It can’t be installed from here. {s.blocked}.</p>}
        </div>
      ) : (
        s.checkedAt && !s.problem && !s.blocked && <p className="font-medium">Nocha is up to date</p>
      )}
      {!a && s.blocked && <p>{s.blocked}.</p>}
      {s.problem && <p className="break-words">Couldn’t look for a new version: {s.problem}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {a && !s.blocked && (
          <Button size="sm" disabled={busy} onClick={() => void act(startUpdate)}>
            {s.run?.state === 'failed' ? 'Try again' : 'Update'}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy || s.checking} onClick={() => void act(checkForUpdate)}>
          {s.checking ? 'Checking…' : 'Check now'}
        </Button>
        {s.checkedAt && <span className="text-muted-foreground">Last checked {s.checkedAt}</span>}
      </div>
    </div>
  )
}
