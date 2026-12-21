import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { NotesPicker } from '#/components/NotesPicker'
import { Gallery } from '#/components/Gallery'
import { RunWatch } from '#/components/RunWatch'
import { VoiceSetup } from '#/components/VoiceSetup'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { finishWelcome, getSetupState, openedWelcome, setNotesHistory } from '#/functions/welcome'
import type { NotesHistory, SetupState } from '#/functions/welcome'
import { noteHref } from '#/lib/switcher'
import { PhoneAccess } from '#/components/PhoneAccess'
import { DM_CHANNEL } from '#/lib/dm'
import { cn } from '#/lib/utils'

// The Welcome flow, for a new install (Home opens it until there's a job): the notes it found, Claude's
// sign-in, the phone, a first job from the gallery (one answer, then Add), and its first run, watched as
// it goes: it starts by itself once the job is made and Claude is signed in.
export const Route = createFileRoute('/welcome')({
  loader: () => getSetupState(),
  head: () => ({ meta: [{ title: 'Welcome · Nocha' }] }),
  component: Welcome,
})

function StepCard({ n, id, title, done, children }: { n: number; id?: string; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border bg-card p-4">
      <h2 className="mb-2 flex items-center gap-2 font-medium">
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full text-xs',
            done ? 'bg-emerald-600 text-white' : 'bg-muted text-muted-foreground',
          )}
        >
          {done ? <Check className="size-3.5" /> : n}
        </span>
        {title}
      </h2>
      <div className="space-y-2 pl-8 text-sm">{children}</div>
    </section>
  )
}

function Welcome() {
  const s = Route.useLoaderData()
  const navigate = useNavigate()
  const router = useRouter()
  const [signedIn, setSignedIn] = useState(false)
  const [job, setJob] = useState<string | null>(null)
  useEffect(() => {
    void openedWelcome().catch(() => {})
  }, [])

  const done = async () => {
    await finishWelcome()
    // It ends on how it all works, the Start here note, while there is one.
    void navigate(s.startHere ? { to: noteHref(s.startHere) } : { to: '/' })
  }

  return (
    <div>
      <PaneHeader title="Welcome" icon={<IconTile icon="👋" size="sm" />} />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 pb-[30vh]">
        <p className="text-sm text-muted-foreground">
          Nocha is an inbox where your agents post: Claude runs their jobs on a schedule, each in its own channel, and you
          answer in their threads. Your first job goes to Assistant; make more agents on the Agents page. Everything is kept as markdown notes, on this machine. A few short steps to the first post.
        </p>

        <StepCard n={1} id="notes" title="Your notes" done={s.notes.count > 0 && s.history.choice !== null}>
          <Notes s={s} />
          <History h={s.history} onChange={() => void router.invalidate()} />
        </StepCard>

        <StepCard n={2} title="Claude" done={signedIn}>
          <p className="text-muted-foreground">Claude Code runs the jobs and answers in threads, with your Claude subscription.</p>
          {!s.confinement && (
            <p className="rounded-md border border-red-300 bg-red-50 p-2 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              This machine’s Linux has no Landlock (Linux 5.13 or later, with Landlock on), which Nocha uses to keep each
              run to the places its rules allow. Without it, runs refuse to start. Docker Desktop on Mac or Windows: please
              tell us, this hasn’t been tried there yet.
            </p>
          )}
          <ClaudeSignIn onSignedIn={() => setSignedIn(true)} />
        </StepCard>

        <StepCard n={3} title="DM an agent" done={s.dmed}>
          <p className="text-muted-foreground">
            Assistant is your first agent. Ask it anything, about your notes too: “What can you do here?” It answers in the message’s thread.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/c/$channel" params={{ channel: DM_CHANNEL }}>
              Message Assistant
            </Link>
          </Button>
        </StepCard>

        <StepCard n={4} title="Phone & devices" done={s.phone}>
          <Phone />
        </StepCard>

        <StepCard n={5} title="Voice (optional)" done={s.voice}>
          <VoiceSetup keySet={s.voice} onSaved={() => void router.invalidate()} />
        </StepCard>

        <StepCard n={6} id="job" title="A first job" done={!!job || s.jobs.length > 0}>
          {s.jobs.length > 0 && !job ? (
            <p>
              You have {s.jobs.length} job{s.jobs.length === 1 ? '' : 's'} already: {s.jobs.map((j) => j.label).join(', ')}.
            </p>
          ) : job ? (
            <p>
              <Check className="mr-1 inline size-4 align-[-3px] text-emerald-600" />
              Added: its channel is{' '}
              <Link to="/c/$channel" params={{ channel: job }} className="text-primary underline">
                #{job}
              </Link>
              . Change anything later by answering its posts.
            </p>
          ) : (
            <>
              <p className="text-muted-foreground">Pick one you’d read tomorrow morning. Its first post comes in a few minutes.</p>
              <Gallery ideas={s.ideas} hasNotes={s.notes.count > 0} historyChosen={s.history.choice !== null} onMade={(name) => setJob(name)} />
              <p className="text-xs text-muted-foreground">
                Something else?{' '}
                <Link to="/new-job" search={{ what: undefined }} className="text-primary underline">
                  Describe it
                </Link>
                {s.notes.count > 0 ? ', or start from a template for your notes (daily review, check-in).' : '.'}
              </p>
            </>
          )}
        </StepCard>

        <StepCard n={7} title="Its first run">
          {job ? (
            <RunWatch job={job} canRun={signedIn} autoStart />
          ) : (
            <p className="text-muted-foreground">Add a job first: its first run starts right away, without waiting for its time.</p>
          )}
        </StepCard>

        {s.startHere && (
          <section className="rounded-xl border bg-card p-4 text-sm">
            <h2 className="mb-1 font-medium">📖 How it all works</h2>
            <p className="text-muted-foreground">
              Why Nocha, and how jobs, channels, threads and notes fit together: in a note in your vault,{' '}
              <Link to={noteHref(s.startHere)} className="text-primary underline">
                Start here
              </Link>
              . It’s yours to change or delete.
            </p>
          </section>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={done}>
            {job ? 'Done' : 'Skip for now'}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Notes({ s }: { s: SetupState }) {
  return <NotesPicker path={s.notes.path} shown={s.notes.shown} mounted={s.notes.mounted} count={s.notes.count} code={s.notes.code} />
}

/** The vault's history: before a job may change a note, you choose whether Nocha keeps one (bin/notes-commit). */
function History({ h, onChange }: { h: NotesHistory; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const choose = async (on: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await setNotesHistory({ data: on })
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => choose(true)} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : 'Keep a history'}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => choose(false)} disabled={busy}>
        No history
      </Button>
    </div>
  )
  return (
    <div className="space-y-2 border-t pt-2">
      <p className="font-medium">A history of your notes</p>
      {h.choice === 'on' ? (
        <p className="flex items-center gap-2">
          <Check className="size-4 text-emerald-600" /> Nocha commits changes to your notes every 15 minutes, in a git repo inside
          the folder, on this computer only. Any change a job makes can be undone.
        </p>
      ) : h.choice === 'off' ? (
        <p className="text-muted-foreground">
          No history: Nocha doesn’t commit your notes. Jobs that change notes can’t be undone from here, so keep a backup of your
          own.{' '}
          <button type="button" className="text-primary underline" onClick={() => choose(true)} disabled={busy}>
            Keep a history after all
          </button>
        </p>
      ) : h.git ? (
        <>
          <p className="text-muted-foreground">
            Your notes are a git repo already. Nocha can commit its changes and everyone else’s to it every 15 minutes, so any change
            a job makes can be undone. It never pushes.
          </p>
          {h.remotes.length > 0 && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              This repo has a remote (<code>{h.remotes.join(', ')}</code>). Whatever pushes there (you, or a plugin like Obsidian Git)
              would push Nocha’s commits too, and with them what jobs wrote in your notes.
            </p>
          )}
          {buttons}
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            Jobs and Claude write in your notes. With a history, Nocha commits every change every 15 minutes, in a git repo inside the
            folder (<code>.git</code>), on this computer only, so any change can be undone. If the folder syncs (iCloud, Dropbox,
            Syncthing), that repo syncs with it. Recommended.
          </p>
          {buttons}
        </>
      )}
      {h.outside.length > 0 && (
        <p className="text-muted-foreground">
          {h.outside.length === 1 ? 'A link' : `${h.outside.length} links`} in your notes point outside the folder, which Nocha can’t
          follow (it sees only this folder): <code>{h.outside.slice(0, 5).join(', ')}</code>
          {h.outside.length > 5 ? ' …' : ''}.
        </p>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

function Phone() {
  return (
    <>
      <p>Open Nocha on your phone, as an app with notifications, or on another computer.</p>
      <PhoneAccess compact />
      <p className="text-muted-foreground">You can do this later (Settings → Phone & devices): everything works here meanwhile.</p>
    </>
  )
}
