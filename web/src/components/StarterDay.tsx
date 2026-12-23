// Start your day (server/starter.server.ts): the jobs built on your notes, all ticked, made with one
// button. On Welcome and on New job, until each has a job.
import { Link, useRouter } from '@tanstack/react-router'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { RunWatch } from '#/components/RunWatch'
import { Button } from '#/components/ui/button'
import { getAiStatus } from '#/functions/claude-login'
import { startMyDay } from '#/functions/starter'
import type { Started, Starter, StarterPart } from '#/functions/starter'

const PARTS: Record<StarterPart, { icon: string; title: string; when: string; line: string }> = {
  checkin: { icon: '🌙', title: 'Evening check-in', when: '21:00', line: 'On a day you’ve written little, a question or two. Your answers go into today’s note.' },
  review: { icon: '🗒', title: 'Daily review', when: '02:00', line: 'Yesterday’s note cleaned up: a summary, to-dos, and pages for the people and topics in it. Your original is kept.' },
  picks: { icon: '📚', title: 'Picks', when: '06:00', line: 'Something to read, watch or listen to, chosen from the ideas and questions in your notes.' },
  brief: { icon: '📰', title: 'Morning brief', when: '07:00', line: 'Your city’s weather, news and what’s on.' },
  tutor: { icon: '🎓', title: 'Tutor', when: '05:00', line: 'A short lesson on what you’re learning, kept in your notes. The next one comes once you’ve read the last.' },
}

export function StarterDay({ starter }: { starter: Starter }) {
  const [off, setOff] = useState<StarterPart[]>([])
  const [city, setCity] = useState('')
  const [topic, setTopic] = useState('')
  const [history, setHistory] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Started[] | null>(null)
  const router = useRouter()

  if (made) return <Made made={made} />
  if (!starter.missing.length) return null

  const parts = starter.missing.filter((p) => !off.includes(p))
  const ready = parts.length > 0 && (!parts.includes('brief') || !!city.trim()) && (!parts.includes('tutor') || !!topic.trim())
  const field = (value: string, set: (v: string) => void, label: string, placeholder: string) => (
    <label className="mt-1 block">
      <span className="text-xs text-muted-foreground">{label}</span>
      <input value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} className="mt-0.5 w-full rounded-md border bg-background px-3 py-1.5" />
    </label>
  )

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      setMade(await startMyDay({ data: { parts, city, topic, history } }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      void router.invalidate()
    }
  }

  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) void start()
      }}
    >
      <div>
        <h2 className="font-medium">Start your day</h2>
        <p className="text-muted-foreground">
          <b className="font-medium text-foreground">Your notes are the point.</b> Write ideas, plans and what happens in
          today’s note, however rough, and these put it to work: the more you write, the better they get. Each run counts
          towards your AI’s usage.
        </p>
      </div>
      <ul className="space-y-3">
        {starter.missing.map((p) => {
          const on = !off.includes(p)
          return (
            <li key={p}>
              <label className="flex gap-2">
                <input type="checkbox" className="mt-1" checked={on} onChange={() => setOff(on ? [...off, p] : off.filter((x) => x !== p))} />
                <span>
                  <span className="font-medium">
                    {PARTS[p].icon} {PARTS[p].title}
                  </span>{' '}
                  <span className="text-xs text-muted-foreground">{PARTS[p].when}</span>
                  <span className="block text-muted-foreground">{PARTS[p].line}</span>
                </span>
              </label>
              {on && p === 'brief' && <div className="pl-6">{field(city, setCity, 'Your city', 'Berlin')}</div>}
              {on && p === 'tutor' && <div className="pl-6">{field(topic, setTopic, 'What you’re learning', 'Italian')}</div>}
            </li>
          )
        })}
      </ul>
      {!starter.historyChosen && (
        <label className="flex gap-2">
          <input type="checkbox" className="mt-1" checked={history} onChange={(e) => setHistory(e.target.checked)} />
          <span>
            Keep a history of my notes
            <span className="block text-xs text-muted-foreground">
              Nocha commits their changes with git, on this computer, so anything a job changes can be undone.
            </span>
          </span>
        </label>
      )}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">What each may read and change</summary>
        <ul className="mt-1 space-y-1">
          {parts.map((p) => (
            <li key={p}>
              <b className="font-medium">{PARTS[p].title}:</b> {starter.access[p].map((a) => a.text).join(' · ')}.
            </li>
          ))}
        </ul>
      </details>
      <Button type="submit" disabled={busy || !ready}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : 'Start my day'}
      </Button>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </form>
  )
}

/** Made: the first posts run now; the rest wait for something of yours to work on. */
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
        <Check className="size-4 text-emerald-600" /> Your day is set
      </h2>
      <p className="text-muted-foreground">
        Now write something in{' '}
        <Link to="/notes/today" className="text-primary underline">
          today’s note
        </Link>
        : an idea, a plan, a few lines on your day, however rough. The
        review, picks and check-in work from it.
      </p>
      {signedIn !== null &&
        made
          .filter((m) => m.now)
          .map((m) => (
            <div key={m.name} className="space-y-1">
              <Link to="/c/$channel" params={{ channel: m.name }} className="font-medium text-primary underline">
                {m.label}
              </Link>
              <RunWatch job={m.name} canRun={signedIn} autoStart notReady="Not signed in: Settings → AI, then run it from its channel with /run." />
            </div>
          ))}
    </section>
  )
}
