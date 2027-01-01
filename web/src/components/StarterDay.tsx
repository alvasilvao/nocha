// Superpower your notes (server/starter.server.ts): says which jobs you get, and makes them with one button. No
// choosing: they're what Nocha is. Only the city and the tutor need something from you, and wait without it.
import { Link, useRouter } from '@tanstack/react-router'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { RunWatch } from '#/components/RunWatch'
import { SetupNext } from '#/components/SetupNext'
import { JobExample } from '#/components/JobExample'
import { StarterJobs } from '#/components/StarterJobs'
import { Button } from '#/components/ui/button'
import { getAiStatus } from '#/functions/claude-login'
import { startMyDay } from '#/functions/starter'
import type { Started, Starter, StarterPart } from '#/functions/starter'
import { getGettingStarted } from '#/functions/welcome'
import { DEFAULT_AGENT } from '#/lib/dm'
import { STARTER_PARTS, firstRuns } from '#/lib/starter-parts'
import { channelLink } from '#/lib/channel-link'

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
      setMade(await startMyDay({ data: { parts, city: answers.city ?? '', topic: answers.tutor ?? '' } }))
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
            Write in today’s note, however rough, and these jobs work from it.
            {given.some((p) => p.agent) && (
              <>
                {' '}You get <b className="font-medium">📓 Journal</b>, an agent that looks after your days
                {given.some((p) => !p.agent) && (
                  <>
                    , and <AgentIcon icon={DEFAULT_AGENT.icon} /> <b className="font-medium">{DEFAULT_AGENT.label}</b> does the rest
                  </>
                )}
                .
              </>
            )}
          </p>
          <div className="rounded-xl border bg-card p-4">
            <StarterJobs parts={given} />
          </div>
          {given.some((p) => p.part === 'review') && <JobExample part="review" label="See a day’s note before and after its review" />}
        </section>
      )}
      {asked.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="font-medium">Optional</h2>
            <p className="text-muted-foreground">Fill one in and you get its job too.{asked.some((p) => p.part === 'tutor') && ' Lessons come from an agent of their own, 🎓 Tutor.'}</p>
          </div>
          {asked.map((p) => (
            <div key={p.part} className="space-y-3 rounded-xl border bg-card p-4">
              {p.part === 'city' && given.some((g) => g.part === 'morning') && <p className="text-muted-foreground">Morning starts with its weather, too.</p>}
              <StarterJobs parts={[p]} />
              <JobExample part={p.part} label="See an example" />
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
  const [started, setStarted] = useState<string | null>(null)
  const [soon] = useState(() => firstRuns(made.map((m) => m.part)))
  useEffect(() => {
    getAiStatus().then(
      (s) => setSignedIn(s.loggedIn),
      () => setSignedIn(false),
    )
    getGettingStarted().then(setStarted, () => {})
  }, [])
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-medium">
        <Check className="size-4 text-success" /> Your notes are superpowered
      </h2>
      <p>Now give them something to work with: an idea, a plan, a few lines on your day, however rough.</p>
      <Button asChild size="lg">
        <Link to="/notes/today">Write today’s note</Link>
      </Button>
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
              <Link {...channelLink(m.name)} className="font-medium text-primary underline">
                {m.label}
              </Link>
              <RunWatch job={m.name} canRun={signedIn} autoStart notReady="Starts once you’re signed in." />
            </div>
          ))}
      {soon.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium">What comes next{signedIn === false && ', once you’re signed in'}</h3>
          <ol className="space-y-1.5">
            {soon.map((p) => (
              <li key={p.part} className="flex gap-3">
                <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{p.when}</span>
                <span>
                  {p.icon} <b className="font-medium">{p.title}:</b> {p.soon}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">If this computer is off or asleep then, a job runs when it’s back.</p>
        </div>
      )}
      {signedIn !== false && <SetupNext after="job" but="write" />}
      {started && (
        <p className="text-muted-foreground">
          How it all works is in a channel,{' '}
          <Link {...channelLink(started)} className="text-primary underline">
            Getting started
          </Link>
          .
        </p>
      )}
    </section>
  )
}
