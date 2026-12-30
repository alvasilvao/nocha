// In Settings → About: whether there's a new version of Nocha, and putting it in: a button where the updater
// runs (bin/nocha-updater), else, for a new version, the command (server/update.server.ts).
import { Body, Group, Row, SwitchRow } from '#/components/settings/parts'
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
      const back = await fetch('/api/health').then(
        (res) => res.ok,
        () => false,
      )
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
      if (first.manage !== false && first.auto && !first.fresh && first.run?.state !== 'updating') void check()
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

  if (!s)
    return (
      <Group title="Updates">
        <Body className="text-muted-foreground">Looking…</Body>
      </Group>
    )
  if (s.manage === false)
    return <Group title="Updates"><Body>Enable admin access for this passkey on the host computer to manage updates.</Body></Group>
  const a = s.available
  if (updating)
    return (
      <Group title="Updates">
        <Body className="space-y-1">
          <div role="status">
            <p className="flex items-center gap-2 font-medium">
              <LoaderCircle className="size-4 animate-spin" />
              {away ? 'Switching: Nocha is away for a moment' : s.run?.step}
            </p>
            {/* Not while it switches: it can't be used for that moment. */}
            {!away && !s.run?.step?.startsWith('Switching') && <p className="text-muted-foreground">You can keep using Nocha while it updates.</p>}
          </div>
        </Body>
      </Group>
    )
  const command = `${s.code ? `cd ${quoted(s.code)} && ` : ''}${s.installed ? '' : 'git pull && '}bin/nocha update`
  return (
    <Group title="Updates">
      <Row
        label={
          a
            ? `Nocha ${a.release} is out`
            : s.problem
              ? 'Couldn’t look for a new version'
              : !s.checkedAt
                ? 'New versions'
                : !s.released
                  ? 'There’s no release yet'
                  : s.fresh
                    ? 'Nocha is up to date'
                    : 'No new version at the last check'
        }
        hint={
          <>
            {s.problem && (a ? `Couldn’t look for a newer one: ${s.problem}` : s.problem)}
            {a && (
              <a href={a.url} target="_blank" rel="noreferrer" className="block text-primary underline">
                What’s new
              </a>
            )}
          </>
        }
      >
        <Button size="sm" variant="outline" disabled={checking} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Check now'}
        </Button>
        {a && s.updater && (
          <Button size="sm" onClick={() => void update()}>
            {s.run?.state === 'failed' ? 'Try again' : 'Update'}
          </Button>
        )}
      </Row>
      {s.run?.state === 'failed' && a && (
        <Body className="space-y-1">
          <p className="font-medium text-destructive">The last update didn’t go in{s.run.at ? ` (${s.run.at})` : ''}</p>
          <p className="break-words text-muted-foreground">{s.run.problem}</p>
          <p className="text-xs text-muted-foreground">
            The whole log is <code>state/update/update.log</code> in the data folder.
          </p>
        </Body>
      )}
      {a && (!s.updater || s.run?.state === 'failed') && (
        <Body>
          <p>{s.updater ? 'Or run this where Nocha is:' : 'To update, run this where Nocha is:'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{command}</code>
            <CopyButton text={command} label="Copy command" />
          </div>
        </Body>
      )}
      <SwitchRow label="Check automatically" checked={s.auto} onChange={(on) => void setUpdateCheck({ data: on }).then(setS, failed)} />
    </Group>
  )
}
