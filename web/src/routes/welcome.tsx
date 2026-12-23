// What you can do with Nocha, and why: a new install opens here once (routes/index.tsx), and it stays in
// Nocha's menu. Pick an example to see what it leaves you; "Get this one" carries it to your first job.
import { createFileRoute, useLoaderData, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { StarterDay } from '#/components/StarterDay'
import { Button } from '#/components/ui/button'
import { getStarter } from '#/functions/starter'
import { keepPick, pickSearch } from '#/lib/first-job'
import { cn } from '#/lib/utils'
import { EXAMPLES } from '#/lib/welcome-examples'

export const Route = createFileRoute('/welcome')({
  head: () => ({ meta: [{ title: 'Welcome · Nocha' }] }),
  loader: () => getStarter(),
  component: Welcome,
})

function Welcome() {
  const left = useLoaderData({ from: '__root__', select: (d) => d.setup.left })
  const starter = Route.useLoaderData()
  const navigate = useNavigate()
  const [id, setId] = useState(EXAMPLES[0].id)
  const example = EXAMPLES.find((e) => e.id === id) ?? EXAMPLES[0]
  // What a job needs before it can be made and run: those come first.
  const first = left.includes('notes') ? 'notes' : left.includes('claude') ? 'ai' : null

  const go = () => {
    if (example.pick) keepPick(example.pick)
    if (first) void navigate({ to: '/settings/{-$section}', params: { section: first } })
    else if (example.pick) void navigate({ to: '/new-job', search: pickSearch(example.pick) })
    else void navigate({ to: '/c/$channel/{-$thread}', params: { channel: 'journal', thread: undefined } })
  }

  return (
    <div>
      <PaneHeader title="Welcome" icon={<IconTile icon="👋" size="sm" />} />
      <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 pb-[20vh] text-sm">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Your notes and ideas, with AI behind them</h2>
          <p className="text-muted-foreground">
            Writing notes and keeping track of your ideas is a good habit, and AI can help you get more out of it: agents
            tidy them, ask about your day, and follow up on your ideas. The notes stay plain files in a folder of yours.
          </p>
          <p className="text-muted-foreground">
            <b className="font-medium text-foreground">The Journal is the place to start:</b> one note for each day, for whatever
            comes up. The more you put there, the more there is to ask about and build on.
          </p>
          <p className="text-muted-foreground">
            <b className="font-medium text-foreground">A channel is a folder of notes,</b> each note a post. It suits things
            that arrive over time, like a job’s results or meeting notes. What you keep and rewrite, like a plan or a person,
            is better as a plain note.
          </p>
        </div>

        <StarterDay starter={starter} />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Examples">
          {EXAMPLES.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-pressed={e.id === example.id}
              onClick={() => setId(e.id)}
              className={cn('rounded-lg border bg-card p-2 text-left font-medium hover:bg-accent', e.id === example.id && 'border-primary ring-1 ring-primary')}
            >
              <span aria-hidden>{e.icon}</span> {e.tab}
            </button>
          ))}
        </div>

        <section className="space-y-3" aria-live="polite">
          <p>{example.why}</p>
          <div className="space-y-3 rounded-xl border bg-card p-3">
            <p className="flex justify-between text-xs text-muted-foreground">
              <span>{example.where}</span>
              <span>Example</span>
            </p>
            {example.entries.map((m, i) => (
              <div key={`${example.id}-${i}`} className={cn('flex gap-2', m.reply && 'ml-6')}>
                <IconTile icon={m.icon} size="sm" />
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-semibold">{m.who}</span> <span className="text-xs text-muted-foreground">{m.when}</span>
                  </p>
                  <div className="md" dangerouslySetInnerHTML={{ __html: m.html }} />
                </div>
              </div>
            ))}
          </div>
          <Button onClick={go}>{example.pick ? 'Get this one' : first ? 'Set it up' : 'Start writing'}</Button>
          {example.pick && first && <p className="text-xs text-muted-foreground">A couple of setup steps first; your choice waits for you at “Superpower your notes”.</p>}
        </section>
      </div>
    </div>
  )
}
