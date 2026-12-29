// The top of a DM (lib/dm.ts): who the agent is, what it's for, its jobs and when they run, and the
// way to it on the Agents page, where it's changed.
import { Link, useLoaderData } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { PageMenu, heldRow } from '#/components/RowMenu'
import { Button } from '#/components/ui/button'
import { getAgentIntro } from '#/functions/agents'
import type { AgentIntro as Intro } from '#/functions/agents'
import { entryWords } from '#/lib/schedule-words'
import { cn } from '#/lib/utils'
import { DEFAULT_SETTINGS } from '#/lib/settings'
import { STEPS } from '#/lib/setup-steps'

const MAX_JOBS = 5
const SUGGESTIONS = ['What can you do for me?', 'What did I write about this week?', 'What’s still open in my notes?']

/** What was shown last, by agent: a DM opened again has it at once, while it's asked again. */
const known = new Map<string, Intro>()

/** `who`: its name and icon, known before the rest is. `loaded`: the rest, as the page came with it (asked again still: it may be older). `empty`: nothing said yet, so a hello, and questions to start with
 * (`onSuggest` puts one in the ask box). */
export function AgentIntro({ id, who, loaded, empty, onSuggest }: { id: string; who: { label: string; icon: string }; loaded?: Intro | null; empty: boolean; onSuggest?: (question: string) => void }) {
  const signedOut = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('claude') })
  const name = useLoaderData({ from: '__root__', select: (d) => (d.settings.name === DEFAULT_SETTINGS.name ? '' : d.settings.name) })
  const [intro, setIntro] = useState<Intro | null>(() => known.get(id) ?? loaded ?? null)
  useEffect(() => {
    let here = true
    getAgentIntro({ data: id }).then(
      (x) => {
        if (x) known.set(id, x)
        else known.delete(id)
        if (here) setIntro(x)
      },
      () => {}, // offline: its name, or what was shown last
    )
    return () => {
      here = false
    }
  }, [id])
  const more = (intro?.jobs.length ?? 0) - MAX_JOBS
  return (
    <section aria-label={`About ${who.label}`} className="space-y-3 px-4 pt-5 pb-4 md:px-5">
      <div className="flex items-center gap-3">
        <IconTile icon={who.icon} seed={id} className="size-14 text-3xl" />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-baseline gap-2">
            <span className="truncate text-lg font-bold">{who.label}</span>
            {intro?.default && <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">default</span>}
          </h3>
          {intro?.about && <p className="text-sm text-muted-foreground">{intro.about}</p>}
        </div>
        {intro && (
          <Button asChild size="sm" variant="outline" className="h-7 shrink-0">
            <Link to="/agents" hash={`agent-${id}`} aria-label={`${who.label} on the Agents page`}>
              View agent
            </Link>
          </Button>
        )}
      </div>
      {intro && intro.jobs.length > 0 && (
        <ul aria-label="Its jobs" className="divide-y rounded-xl border bg-card text-sm">
          {intro.jobs.slice(0, MAX_JOBS).map((j) => (
            <li key={j.name}>
              <PageMenu title={`${j.icon} ${j.label}`}>
              {(ref, menuOpen) => (
              <Link ref={ref} data-menu={menuOpen ? '' : undefined} to="/agents" hash={`job-${j.name}`} className={cn(heldRow, 'flex items-center gap-2 px-3 py-2 hover:bg-accent')}>
                <span aria-hidden>{j.icon}</span>
                <span className="shrink-0 font-medium">{j.label}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {j.paused ? 'paused' : j.when.length ? j.when.map(entryWords).join(' · ') : 'not scheduled'}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              )}
              </PageMenu>
            </li>
          ))}
          {more > 0 && (
            <li>
              <Link to="/agents" hash={`agent-${id}`} className="block px-3 py-2 text-xs text-muted-foreground hover:bg-accent">
                and {more} more
              </Link>
            </li>
          )}
        </ul>
      )}
      {empty && (
        <div className="space-y-2 text-sm">
          <p>
            👋 Hi{name && `, ${name}`}. I’m {who.label}. I can read your notes{intro && intro.jobs.length > 0 ? ' and I know my jobs' : ''}: ask me anything below, and I’ll answer in a thread.
          </p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((q) => (
              <Button key={q} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" onClick={() => onSuggest?.(q)}>
                {q}
              </Button>
            ))}
          </div>
          {signedOut && (
            <p className="text-muted-foreground">
              I can’t answer until you{' '}
              <Link {...STEPS.claude.link} className="text-primary underline">
                sign in to your AI
              </Link>
              .
            </p>
          )}
        </div>
      )}
    </section>
  )
}
