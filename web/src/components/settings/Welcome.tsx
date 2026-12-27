// Settings → Welcome. What you can do with Nocha, and why: a new install opens here once (routes/index.tsx), and
// it's in Nocha's menu too and on top of Finish setting up. It only tells: the jobs Nocha comes with, and examples of
// what comes of them. Setting up is Finish setting up's (components/SetupList.tsx).
import { Link, useLoaderData } from '@tanstack/react-router'
import { useState } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { IconTile } from '#/components/IconTile'
import { StarterJobs } from '#/components/StarterJobs'
import { DEFAULT_AGENT } from '#/lib/dm'
import { channelLink } from '#/lib/channel-link'
import { STARTER_PARTS } from '#/lib/starter-parts'
import { cn } from '#/lib/utils'
import { EXAMPLES } from '#/lib/welcome-examples'

/** `started`: the Getting started channel's name, while it's there. */
export function Welcome({ started }: { started: string | null }) {
  const settingUp = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('job') })
  const [id, setId] = useState(EXAMPLES[0].id)
  const example = EXAMPLES.find((e) => e.id === id) ?? EXAMPLES[0]

  return (
    <section id="welcome" className="max-w-2xl space-y-5 pb-[20vh] text-sm">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Your notes and ideas, with AI behind them</h2>
        <p className="text-muted-foreground">Write things down as they come, rough is fine. Nocha’s agents take it from there:</p>
        <ol className="list-decimal space-y-1 pl-5 marker:text-muted-foreground">
          <li>
            <b className="font-medium">You write in the Journal,</b> one note for each day.
          </li>
          <li>
            <b className="font-medium">Agents do jobs with your notes,</b> each at its time: tidying the day, or finding something to read.
          </li>
          <li>
            <b className="font-medium">What they make arrives as posts,</b> under your day’s note or in a channel, like messages from a colleague.
          </li>
          <li>
            <b className="font-medium">You reply under a post,</b> and the agent answers, or changes how it does the job.
          </li>
        </ol>
        <p className="text-muted-foreground">
          It’s all plain files in a folder of yours.
          {started && (
            <>
              {' '}
              <Link {...channelLink(started)} className="text-primary underline">
                Getting started
              </Link>{' '}
              shows you around, in a channel.
            </>
          )}
        </p>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">What you get</h2>
          <p className="text-muted-foreground">
            Your agent, <AgentIcon icon={DEFAULT_AGENT.icon} /> {DEFAULT_AGENT.label}, does these jobs for you, each at its time.
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <StarterJobs parts={STARTER_PARTS} />
        </div>
        {settingUp && <p className="text-muted-foreground">To get them, go through “Finish setting up”, on top of the list.</p>}
      </section>

      <section>
        <h2 className="text-base font-semibold">What stays here</h2>
        <p className="text-muted-foreground">
          Your notes, posts and settings are on your own computer. What a job works on goes to your AI’s provider, and a job that uses the web visits
          pages. Each job can only read and write what its rules say, and it can’t change them.
        </p>
      </section>

      <div>
        <h2 className="text-base font-semibold">What it looks like</h2>
        <p className="text-muted-foreground">Made-up examples of what you’d find in Nocha once it’s set up. Choose one to see it.</p>
      </div>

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
      </section>
    </section>
  )
}
