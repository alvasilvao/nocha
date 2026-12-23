// The gallery (templates/gallery.toml, server/new-job.server.ts): good first jobs, each added with one
// answer. New job's ideas.
import { Link, useLoaderData, useRouter } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { addGalleryIdea } from '#/functions/welcome'
import type { Idea } from '#/functions/welcome'
import { cn } from '#/lib/utils'

/** When an idea runs, in words: "every day at 07:00", "Fri at 09:00". */
function when(schedule: string[]) {
  return schedule.map((e) => (/^\d/.test(e) ? `every day at ${e}` : e.replace(/ (\d)/, ' at $1'))).join(', ')
}

/** The ideas as cards: pick one, answer its question, Add it. onMade gets the job's name and its label
 * as its channel shows it. One that changes notes waits until their
 * history is chosen (Settings → Notes). */
export function Gallery({
  ideas,
  onMade,
  agent,
  initial,
}: {
  ideas: Idea[]
  /** The idea chosen to start with (its id). */
  initial?: string
  /** The agent the job goes to (New job for an agent); left out: the default agent. */
  agent?: string
  onMade: (name: string, label: string) => void
}) {
  const historyChosen = useLoaderData({ from: '__root__', select: (d) => !d.setup.left.includes('notes') })
  const [pick, setPick] = useState<Idea | null>(() => ideas.find((i) => i.id === initial) ?? null)
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const add = async () => {
    if (!pick) return
    setBusy(true)
    setError(null)
    try {
      const { name } = await addGalleryIdea({ data: { id: pick.id, answer, agent } })
      onMade(name, `${pick.icon} ${pick.label.replace('{answer}', answer.trim())}`)
      void router.invalidate()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {ideas.map((i) => (
          <button
            key={i.id}
            type="button"
            onClick={() => {
              setPick(i)
              setAnswer('')
              setError(null)
            }}
            className={cn('rounded-lg border p-2 text-left hover:bg-accent', pick?.id === i.id && 'border-primary ring-1 ring-primary')}
          >
            <div className="font-medium">
              {i.icon} {i.title}
            </div>
            <div className="text-xs text-muted-foreground">{i.line}</div>
          </button>
        ))}
      </div>
      {pick && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          {pick.ask && (
            <label className="block">
              <span className="text-xs text-muted-foreground">{pick.ask}</span>
              <input
                autoFocus
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder={pick.example}
                className="mt-1 w-full rounded-md border bg-background px-3 py-1.5"
              />
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            Runs {when(pick.schedule)}. {pick.access.map((a) => a.text).join(' · ')}.
          </p>
          {pick.needsNotes && !historyChosen && (
            <p className="text-muted-foreground">This one changes your notes: first choose whether to keep a history of them, in <Link to="/settings/{-$section}" params={{ section: 'notes' }} className="text-primary underline">Settings → Notes</Link>.</p>
          )}
          <Button size="sm" type="submit" disabled={busy || (!!pick.ask && !answer.trim()) || (pick.needsNotes && !historyChosen)}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : 'Add it'}
          </Button>
          {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
        </form>
      )}
    </div>
  )
}
