// Superpower your notes (server/starter.server.ts): says which jobs you get, and makes them with one button. No
// choosing: they're what Nocha is. Only the city brief and the tutor need something from you, and wait without it.
import { Link, useRouter } from '@tanstack/react-router'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { RunWatch } from '#/components/RunWatch'
import { StarterJobs } from '#/components/StarterJobs'
import { Button } from '#/components/ui/button'
import { getAiStatus } from '#/functions/claude-login'
import { startMyDay } from '#/functions/starter'
import type { Started, Starter, StarterPart } from '#/functions/starter'
import { DEFAULT_AGENT } from '#/lib/dm'
import { STARTER_PARTS } from '#/lib/starter-parts'

export function StarterDay({ starter }: { starter: Starter }) {
  const [answers, setAnswers] = useState<Partial<Record<StarterPart, string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Started[] | null>(null)
  const router = useRouter()

  if (made) return <Made made={made} />

  const missing = STARTER_PARTS.filter((p) => starter.missing.includes(p.part))
  const given = missing.filter((p) => !p.ask)
  const asked = missing.filter((p) => p.ask)
  if (!missing.length)
    return (
      <p className="text-muted-foreground">
        You have all of these jobs. They’re on{' '}
        <Link to="/agents" className="text-primary underline">
          Agents
        </Link>
        , to change or stop.
      </p>
    )

  const start = async () => {
    const parts = [...given, ...asked.filter((p) => answers[p.part]?.trim())].map((p) => p.part)
    // Only when the others are made already.
    if (!parts.length) return setError('Fill in at least one.')
    setBusy(true)
    setError(null)
    try {
      setMade(await startMyDay({ data: { parts, city: answers.brief ?? '', topic: answers.tutor ?? '' } }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      void router.invalidate()
    }
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) void start()
      }}
    >
      {given.length > 0 && (
        <section className="space-y-3">
          <p>
            Write in today’s note, however rough. Your agent, {DEFAULT_AGENT.icon} <b className="font-medium">{DEFAULT_AGENT.label}</b>, works from it with these jobs:
          </p>
          <div className="rounded-xl border bg-card p-4">
            <StarterJobs parts={given} />
          </div>
        </section>
      )}
      {asked.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="font-medium">Optional</h2>
            <p className="text-muted-foreground">Fill one in and you get its job too.</p>
          </div>
          {asked.map((p) => (
            <div key={p.part} className="space-y-3 rounded-xl border bg-card p-4">
              <StarterJobs parts={[p]} />
              <label className="block">
                <span className="text-xs text-muted-foreground">{p.ask!.label}</span>
                <input
                  value={answers[p.part] ?? ''}
                  onChange={(e) => {
                    setAnswers({ ...answers, [p.part]: e.target.value })
                    setError(null)
                  }}
                  placeholder={`${p.ask!.example}, say`}
                  className="field mt-0.5 w-full px-3 py-1.5"
                />
              </label>
            </div>
          ))}
        </section>
      )}
      <div className="space-y-2">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : 'Superpower my notes'}
        </Button>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Each run counts towards your AI’s usage. You can change or stop any job later, on Agents.
          {starter.startsHistory && ' Nocha keeps a history of your notes (git, on this computer), so what a job changes can be undone.'}
        </p>
      </div>
    </form>
  )
}

/** Made: the first posts run now, or once signed in; the rest wait for something of yours to work on. */
function Made({ made }: { made: Started[] }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => {
    getAiStatus().then(
      (s) => setSignedIn(s.loggedIn),
      () => setSignedIn(false),
    )
  }, [])
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-medium">
        <Check className="size-4 text-success" /> Your notes are superpowered
      </h2>
      <p className="text-muted-foreground">
        Now write something in{' '}
        <Link to="/notes/today" className="text-primary underline">
          today’s note
        </Link>
        : an idea, a plan, a few lines on your day, however rough. The
        review, picks and check-in work from it.
      </p>
      {signedIn === false && (
        <div className="space-y-2 rounded-lg border p-3">
          <p>
            <b className="font-medium">Sign in to your AI</b> {made.some((m) => m.now) ? 'and the first posts start' : 'so they can run, each at its time'}. You can also do it later, or use
            another AI, in{' '}
            <Link to="/settings/{-$section}" params={{ section: 'ai' }} className="text-primary underline">
              Settings → AI
            </Link>
            .
          </p>
          <ClaudeSignIn onSignedIn={() => setSignedIn(true)} />
        </div>
      )}
      {signedIn !== null &&
        made
          .filter((m) => m.now)
          .map((m) => (
            <div key={m.name} className="space-y-1">
              <Link to="/c/$channel/{-$thread}" params={{ channel: m.name, thread: undefined }} className="font-medium text-primary underline">
                {m.label}
              </Link>
              <RunWatch job={m.name} canRun={signedIn} autoStart notReady="Starts once you’re signed in." />
            </div>
          ))}
    </section>
  )
}
