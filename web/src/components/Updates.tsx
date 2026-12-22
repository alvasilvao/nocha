// Settings → Updates: whether there's a new version of Nocha, and the command that puts it in. Nocha can't
// do that itself: its container reaches neither Docker nor the code folder (server/update.server.ts).
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { checkForUpdate, getUpdate, setUpdateCheck } from '#/functions/update'
import type { UpdateState } from '#/functions/update'
import { failed } from '#/lib/notice'

const quoted = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

export function Updates() {
  const router = useRouter()
  const [s, setS] = useState<UpdateState | null>(null)
  const [checking, setChecking] = useState(false)
  useEffect(() => void getUpdate().then(setS, failed), [])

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

  if (!s) return <p className="text-sm text-muted-foreground">Looking…</p>
  const a = s.available
  const command = `${s.code ? `cd ${quoted(s.code)} && ` : ''}git pull && bin/nocha update`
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
        s.checkedAt && !s.problem && <p className="font-medium">{s.released ? 'Nocha is up to date' : 'There’s no release of Nocha yet'}</p>
      )}
      {s.problem && <p className="break-words">Couldn’t look for a new version: {s.problem}</p>}
      <div className="space-y-2">
        <p className={a ? undefined : 'text-muted-foreground'}>To update, on the computer Nocha runs on:</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{command}</code>
          <CopyButton text={command} label="Copy command" />
        </div>
        <p className="text-muted-foreground">It tries the new version on a copy of your data first. If that doesn’t work, this one stays.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" disabled={checking} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Check now'}
        </Button>
        {s.checkedAt && <span className="text-muted-foreground">Last checked {s.checkedAt}</span>}
      </div>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={s.auto}
          onChange={(e) => void setUpdateCheck({ data: e.target.checked }).then(setS, failed)}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          Look for new versions
          <span className="block text-xs text-muted-foreground">Asks GitHub a few times a day. Nothing about your notes is sent.</span>
        </span>
      </label>
    </div>
  )
}
