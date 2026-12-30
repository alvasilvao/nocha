// Settings → Notes, and the first step of Finish setting up: which folder your notes are, and whether
// Nocha keeps a history of it.
import { Body, Group, SwitchRow } from '#/components/settings/parts'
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
import { channelLink } from '#/lib/channel-link'

export function NotesSetup() {
  const router = useRouter()
  const [s, setS] = useState<SetupState | null>(null)
  const load = () => getSetupState().then(setS, failed)
  useEffect(() => void load(), [])
  if (!s) return <p className="text-sm text-muted-foreground">Looking…</p>
  return (
    <Folder
      s={s}
      onDone={async () => {
        toast('Saved')
        await makeToday().catch(() => {})
        await Promise.all([load(), router.invalidate()])
      }}
    />
  )
}

/** Whether jobs can run here at all: said over Claude's sign-in, only when they can't. */
export function Confinement() {
  const [state, setState] = useState<SetupState['confinement']>('works')
  useEffect(
    () =>
      void getSetupState().then(
        (s) => setState(s.confinement),
        () => {},
      ),
    [],
  )
  if (state === 'works') return null
  return (
    <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
      {state === 'missing'
        ? 'Jobs can’t run here: this computer’s Linux has no Landlock, which keeps them to their own folders. On a Mac, update Docker Desktop.'
        : 'Jobs can’t run here: the lock that keeps them to their own folders refuses your notes or Nocha’s files. On a Mac, open Docker Desktop › Settings › General, change the file sharing implementation from VirtioFS to gRPC FUSE, then Apply & restart. On Linux, use Docker Engine instead of Docker Desktop.'}
    </p>
  )
}

/** The folder, and whether Nocha keeps a history of it (bin/notes-commit): on with the first job, unless chosen here. */
function Folder({ s, onDone }: { s: SetupState; onDone: () => Promise<void> }) {
  const h = s.history
  // A repo that's pushed somewhere would push Nocha's commits too: only if you say so.
  const [keep, setKeep] = useState(h.choice ? h.choice === 'on' : h.remotes.length === 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async (on = keep) => {
    setBusy(true)
    setError(null)
    try {
      await setNotesHistory({ data: on })
      await onDone()
    } catch (e) {
      // The choice may be saved and only the first commit have failed: show what Nocha has now.
      const now = (await getSetupState().catch(() => null))?.history.choice
      if (now) setKeep(now === 'on')
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Group
        title="Folder"
        note={
          s.gettingStarted && (
            <>
              New here? Read{' '}
              <Link {...channelLink(s.gettingStarted)} className="text-primary underline">
                Getting started
              </Link>
              , a channel on how it all works.
            </>
          )
        }
      >
        <Body>
          {s.manage === false ? (
            <p>Enable admin access for this passkey on the host computer to browse or change notes folders.</p>
          ) : (
            <NotesPicker path={s.notes.path} shown={s.notes.shown} mounted={s.notes.mounted} count={s.notes.count} code={s.notes.code} host={s.notes.host} />
          )}
          {h.outside.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Nocha can’t follow {h.outside.length === 1 ? 'a link' : `${h.outside.length} links`} to places outside this folder:{' '}
              <code>{h.outside.slice(0, 3).join(', ')}</code>
              {h.outside.length > 3 ? ' …' : ''}
            </p>
          )}
        </Body>
      </Group>
      <Group title="History">
        <SwitchRow
          label="Keep a history of your notes (git)"
          hint={h.git ? 'Commits to the folder’s git repo every 15 minutes. Never pushes.' : 'In a git repo in the folder, on this computer.'}
          checked={keep}
          disabled={busy}
          onChange={(on) => {
            setKeep(on)
            // Chosen before: saved at once. The first time, with Save, as the step it is.
            if (h.choice) void go(on)
          }}
        />
        {h.remotes.length > 0 && keep && (
          <Body className="text-warning-text">
            What you push to <code>{h.remotes.join(', ')}</code> would include those commits.
          </Body>
        )}
        {(!h.choice || error) && (
          <Body>
            {!h.choice && (
              <Button size="sm" onClick={() => void go()} disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : 'Save'}
              </Button>
            )}
            {error && <p className="text-destructive">{error}</p>}
          </Body>
        )}
      </Group>
    </>
  )
}
