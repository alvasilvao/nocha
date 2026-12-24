// Settings → Updates: whether there's a new version of Nocha, and putting it in: a button where the updater
// runs (bin/nocha-updater), else, for a new version, the command (server/update.server.ts).
import { useRouter } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { checkForUpdate, getUpdate, setUpdateCheck, startUpdate } from '#/functions/update'
import type { UpdateState } from '#/functions/update'
import { hasUnsavedDraft } from '#/lib/build'
import { failed } from '#/lib/notice'

const quoted = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

export function Updates() {
  const router = useRouter()
  const [s, setS] = useState<UpdateState | null>(null)
  const [checking, setChecking] = useState(false)
  const [away, setAway] = useState(false)
  const [tick, setTick] = useState(0)
  // An update was going while this page was open.
  const going = useRef(false)

  const take = (next: UpdateState) => {
    // The new version is live: its own page, from here on.
    if (going.current && next.run?.state === 'done' && !hasUnsavedDraft()) return location.reload()
    going.current = next.run?.state === 'updating'
    setAway(false)
    setS(next)
  }
  const load = async () => {
    try {
      take(await getUpdate())
    } catch (e) {
      if (!going.current) return failed(e)
      // Away while it switches. Back, but maybe not to this page's (older) questions: load the new one.
      setAway(true)
      const back = await fetch('/api/health').then((res) => res.ok, () => false)
      if (back && !hasUnsavedDraft()) location.reload()
    } finally {
      setTick((n) => n + 1)
    }
  }
  const check = async () => {
    setChecking(true)
    try {
      setS(await checkForUpdate())
      void router.invalidate()
    } catch (e) {
      failed(e)
    } finally {
      setChecking(false)
    }
  }

  const update = async () => {
    try {
      take(await startUpdate())
      // The left panel's row says it's updating.
      void router.invalidate()
    } catch (e) {
      failed(e)
    }
  }

  // Opened with an old answer: look again (unless it's told not to by itself).
  useEffect(() => {
    void getUpdate().then((first) => {
      take(first)
      if (first.auto && !first.fresh && first.run?.state !== 'updating') void check()
    }, failed)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, [])
  const updating = s?.run?.state === 'updating'
  useEffect(() => {
    if (!updating) return
    const t = setTimeout(() => void load(), 2000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- every 2 s while it updates: tick is each answer
  }, [updating, tick])

  if (!s) return <p className="text-sm text-muted-foreground">Looking…</p>
  const a = s.available
  if (updating)
    return (
      <div className="space-y-1 text-sm" role="status">
        <p className="flex items-center gap-2 font-medium">
          <LoaderCircle className="size-4 animate-spin" />
          {away ? 'Switching: Nocha is away for a moment' : s.run?.step}
        </p>
        {/* Not while it switches: it can't be used for that moment. */}
        {!away && !s.run?.step?.startsWith('Switching') && <p className="text-muted-foreground">You can keep using Nocha while it updates.</p>}
      </div>
    )
  const command = `${s.code ? `cd ${quoted(s.code)} && ` : ''}${s.installed ? '' : 'git pull && '}bin/nocha update`
  return (
    <div className="space-y-4 text-sm">
      {a ? (
        <p className="font-medium">
          Nocha {a.release} is out.{' '}
          <a href={a.url} target="_blank" rel="noreferrer" className="font-normal text-primary underline">
            What’s new
          </a>
        </p>
      ) : (
        s.checkedAt &&
        !s.problem && (
          <p className="font-medium">
            {!s.released ? 'There’s no release yet' : s.fresh ? 'Nocha is up to date' : 'No new version at the last check'}
          </p>
        )
      )}
      {s.problem && <p className="break-words">Couldn’t look for a new version: {s.problem}</p>}
      {s.run?.state === 'failed' && a && (
        <div className="space-y-1 rounded-lg border border-destructive/40 px-3 py-2">
          <p className="font-medium">The last update didn’t go in{s.run.at ? ` (${s.run.at})` : ''}</p>
          <p className="break-words text-muted-foreground">{s.run.problem}</p>
          <p className="text-xs text-muted-foreground">
            The whole log is <code>state/update/update.log</code> in the data folder.
          </p>
        </div>
      )}
      {a && s.updater && (
        <div className="space-y-2">
          <Button size="sm" onClick={() => void update()}>
            {s.run?.state === 'failed' ? 'Try again' : 'Update'}
          </Button>
        </div>
      )}
      {a && (!s.updater || s.run?.state === 'failed') && <div className="space-y-2">
        <p>{s.updater ? 'Or run this where Nocha is:' : 'To update, run this where Nocha is:'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{command}</code>
          <CopyButton text={command} label="Copy command" />
        </div>
      </div>}
      <Button size="sm" variant="outline" disabled={checking} onClick={() => void check()}>
        {checking ? 'Checking…' : 'Check now'}
      </Button>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={s.auto}
          onChange={(e) => void setUpdateCheck({ data: e.target.checked }).then(setS, failed)}
          className="size-4"
        />
        Check automatically
      </label>
    </div>
  )
}
