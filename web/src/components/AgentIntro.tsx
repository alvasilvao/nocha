// The top of a DM (lib/dm.ts): who the agent is, what it's for, its jobs and when they run, and the
// way to it on the Agents page, where it's changed.
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { Button } from '#/components/ui/button'
import { getAgentIntro } from '#/functions/agents'
import type { AgentIntro as Intro } from '#/functions/agents'
import { entryWords } from '#/lib/schedule-words'

const MAX_JOBS = 5

/** What was shown last, by agent: a DM opened again has it at once, while it's asked again. */
const known = new Map<string, Intro>()

/** `who`: its name and icon, known before the rest is. `empty`: nothing said yet, so how to start too. */
export function AgentIntro({ id, who, empty }: { id: string; who: { label: string; icon: string }; empty: boolean }) {
  const [intro, setIntro] = useState<Intro | null>(() => known.get(id) ?? null)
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
              <Link to="/agents" hash={`job-${j.name}`} className="flex items-center gap-2 px-3 py-2 hover:bg-accent">
                <span aria-hidden>{j.icon}</span>
                <span className="shrink-0 font-medium">{j.label}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                  {j.paused ? 'paused' : j.when.length ? j.when.map(entryWords).join(' · ') : 'not scheduled'}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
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
        <p className="text-sm text-muted-foreground">
          Ask {who.label} anything below: it knows your notes{intro && intro.jobs.length > 0 ? ' and its jobs' : ''}, and answers in a thread.
        </p>
      )}
    </section>
  )
}
