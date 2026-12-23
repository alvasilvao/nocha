// Settings → Notes, and the first step of Finish setting up: which folder your notes are, and whether
// Nocha keeps a history of it.
import { Link, useRouter } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { NotesPicker } from '#/components/NotesPicker'
import { Button } from '#/components/ui/button'
import { makeToday } from '#/functions/notes'
import { getSetupState, setNotesHistory } from '#/functions/welcome'
import type { SetupState } from '#/functions/welcome'
import { failed } from '#/lib/notice'
import { noteHref } from '#/lib/switcher'

export function NotesSetup() {
  const router = useRouter()
  const [s, setS] = useState<SetupState | null>(null)
  const load = () => getSetupState().then(setS, failed)
  useEffect(() => void load(), [])
  if (!s) return <p className="text-sm text-muted-foreground">Looking…</p>
  return (
    <div className="space-y-3 text-sm">
      <Folder
        s={s}
        onDone={async () => {
          toast('Saved')
          await makeToday().catch(() => {})
          await Promise.all([load(), router.invalidate()])
        }}
      />
      {s.startHere && (
        <p className="text-muted-foreground">
          New here? Read{' '}
          <Link to={noteHref(s.startHere)} className="text-primary underline">
            Start here
          </Link>
          , a note on how it all works.
        </p>
      )}
    </div>
  )
}

/** Whether jobs can run here at all: said over Claude's sign-in, only when they can't. */
export function Confinement() {
  const [state, setState] = useState<SetupState['confinement']>('works')
  useEffect(() => void getSetupState().then((s) => setState(s.confinement), () => {}), [])
  if (state === 'works') return null
  return (
    <p className="rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {state === 'missing'
        ? 'Jobs can’t run here: this computer’s Linux has no Landlock, which keeps them to their own folders. On a Mac, update Docker Desktop.'
        : 'Jobs can’t run here: the lock that keeps them to their own folders refuses Nocha’s files. On a Mac, open Docker Desktop › Settings › General, change the file sharing implementation from VirtioFS to gRPC FUSE, then Apply & restart.'}
    </p>
  )
}

/** The folder, and whether Nocha keeps a history of it (bin/notes-commit): asked before a job may change a note. */
function Folder({ s, onDone }: { s: SetupState; onDone: () => Promise<void> }) {
  const h = s.history
  // A repo that's pushed somewhere would push Nocha's commits too: only if you say so.
  const [keep, setKeep] = useState(h.choice ? h.choice === 'on' : h.remotes.length === 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    setBusy(true)
    setError(null)
    try {
      await setNotesHistory({ data: keep })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <NotesPicker path={s.notes.path} shown={s.notes.shown} mounted={s.notes.mounted} count={s.notes.count} code={s.notes.code} host={s.notes.host} />
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>
          Keep a history, so changes can be undone
          <span className="block text-xs text-muted-foreground">
            {h.git ? 'Commits to the folder’s git repo every 15 minutes. Never pushes.' : 'In a git repo in the folder, on this computer.'}
          </span>
        </span>
      </label>
      {h.remotes.length > 0 && keep && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          What you push to <code>{h.remotes.join(', ')}</code> would include those commits.
        </p>
      )}
      {h.outside.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Nocha can’t follow {h.outside.length === 1 ? 'a link' : `${h.outside.length} links`} to places outside this folder: <code>{h.outside.slice(0, 3).join(', ')}</code>
          {h.outside.length > 3 ? ' …' : ''}
        </p>
      )}
      <Button size="sm" onClick={() => void go()} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : 'Save'}
      </Button>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </>
  )
}
