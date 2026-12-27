import { Link, Outlet, createFileRoute, useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronRight, MessageCircle, RotateCw, ShieldCheck } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AgentsGuide } from '#/components/AgentsGuide'
import { IconTile } from '#/components/IconTile'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { PaneTopFill, PaneTopLine } from '#/components/PaneTop'
import { AgentForm } from '#/components/agents/AgentForm'
import { AgentSection } from '#/components/agents/AgentSection'
import { ASK_NOCHA, askNocha } from '#/components/threads/NewThread'
import { Button } from '#/components/ui/button'
import { getAgents } from '#/functions/agents'
import type { AgentCard } from '#/functions/agents'
import { hasThreadAt } from '#/lib/channel-link'
import { whenAt } from '#/lib/dates'
import { useShownPathname } from '#/lib/page-transition'
import { reset } from '#/lib/swipe'
import { cn } from '#/lib/utils'

// The agents (server/agents.server.ts). At first only the agents, each a row with DM. Clicked, an
// agent opens and shows who it is, its limits and its jobs: every job with its times, its next and last run, and
// what can be changed here (on or paused, its times, its agent, Run now, Edit, Delete); its log and
// prompt when opened. Show all jobs opens every agent, with today's runs first. On top, Ask Nocha: a new thread with it, beside the list (agents.$thread.tsx),
// where it works out whether what I want takes an agent, a job or several (lib/dm_actions.py).
export const Route = createFileRoute('/agents')({
  loader: () => getAgents(),
  head: () => ({ meta: [{ title: 'Agents · Nocha' }] }),
  component: AgentsPage,
})

function AgentsPage() {
  const { page, now: loadedAt } = Route.useLoaderData()
  const router = useRouter()
  const [now, setNow] = useState(loadedAt)
  // A thread with Nocha open beside the list, or on a phone over it.
  const threadOpen = hasThreadAt(useShownPathname())
  const list = useRef<HTMLDivElement>(null)
  // The pane scrolls the list; with a thread beside it, the list does itself, from where it was.
  const place = useRef(0)
  useLayoutEffect(() => {
    reset(list.current)
    if (threadOpen) return void list.current?.scrollTo(0, place.current)
    const pane = document.getElementById('pane')
    const keep = () => void (place.current = pane?.scrollTop ?? 0)
    pane?.addEventListener('scroll', keep, { passive: true })
    return () => pane?.removeEventListener('scroll', keep)
  }, [threadOpen])
  // A new agent, its fields filled in by hand.
  const [adding, setAdding] = useState(false)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const agents = 'error' in page ? [] : page.agents
  const allOpen = agents.length > 0 && agents.every((a) => opened.has(a.id))
  const toggle = (id: string) =>
    setOpened((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  // A link to a job (#job-<name>: a channel's About, the calendar) or an agent (#agent-<id>: its DM)
  // opens the agent and goes there.
  const hash = useRouterState({ select: (s) => s.location.hash })
  const linked = agents.find((a) => `agent-${a.id}` === hash || a.jobs.some((j) => `job-${j.name}` === hash))?.id
  useEffect(() => {
    if (linked) setOpened((was) => new Set(was).add(linked))
  }, [linked, hash])
  const linkedOpen = !!linked && opened.has(linked)
  useEffect(() => {
    if (linkedOpen) document.getElementById(hash)?.scrollIntoView({ block: 'start' })
  }, [linkedOpen, hash])
  // Countdowns move on their own; the data reloads every minute.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 15_000)
    const reload = setInterval(() => router.invalidate(), 60_000)
    return () => {
      clearInterval(tick)
      clearInterval(reload)
    }
  }, [router])

  return (
    // Wide: the thread starts under the page's header, which runs across both (components/PaneTop.tsx).
    <div
      className={cn(
        threadOpen &&
          'relative lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)] lg:grid-rows-[var(--pane-header)_minmax(0,1fr)]',
      )}
    >
      <div id="agents-list" ref={list} className={cn(threadOpen && 'max-lg:hidden lg:row-span-2 lg:h-full lg:overflow-y-auto')}>
      <PaneHeader title="Agents" icon={<IconTile icon="🤖" size="sm" />}>
        {agents.some((a) => a.jobs.length > 0) && (
          <Button size="sm" variant="outline" className="h-7" onClick={() => setOpened(new Set(allOpen ? [] : agents.map((a) => a.id)))}>
            {allOpen ? 'Hide jobs' : 'Show all jobs'}
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Reload" onClick={() => router.invalidate()}>
          <RotateCw />
        </Button>
      </PaneHeader>
      <div className="space-y-4 px-3 pt-3 pb-[30vh]">
        {'error' in page ? (
          <Empty>Couldn't read the agents: {page.error}</Empty>
        ) : (
          <>
            {adding ? (
              <AgentForm onDone={() => setAdding(false)} />
            ) : (
              <section className="space-y-2.5 rounded-xl border bg-card p-3">
                <div>
                  <h2 className="font-semibold">New agent or job</h2>
                  <p className="text-sm text-muted-foreground">
                    An <b className="font-medium text-foreground">agent</b> is a coworker, like a Tutor. A <b className="font-medium text-foreground">job</b> is
                    something it does at set times, like a lesson every morning. Tell Nocha what you want done, and it works out which you need.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild size="sm">
                    <a
                      href={ASK_NOCHA}
                      onClick={(e) => {
                        // A new tab or window is the browser's.
                        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                        e.preventDefault()
                        askNocha(router)
                      }}
                    >
                      <MessageCircle /> Ask Nocha
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/new-job">Ideas and templates</Link>
                  </Button>
                  <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setAdding(true)}>
                    Make an agent by hand
                  </Button>
                </div>
              </section>
            )}
            {allOpen && <NextRuns agents={page.agents} now={now} />}
            {page.agents.map((a) => (
              <AgentSection key={a.id} a={a} agents={page.agents} now={now} open={opened.has(a.id)} onToggle={() => toggle(a.id)} />
            ))}
            {Object.keys(page.errors).length > 0 && (
              <section className="rounded-xl border border-destructive/40 bg-card p-3 text-xs">
                <h2 className="pb-1 font-medium text-destructive">These don't read</h2>
                <ul className="space-y-1">
                  {Object.entries(page.errors).map(([k, why]) => (
                    <li key={k}>
                      <code>{k}</code>: {why}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <Link to="/permissions" className="flex items-center gap-2 rounded-xl border bg-card p-3 text-sm font-medium hover:bg-accent">
              <ShieldCheck className="size-4 text-muted-foreground" />
              What agents can reach
              <ChevronRight className="ml-auto size-4 text-muted-foreground" />
            </Link>
            <AgentsGuide />
          </>
        )}
      </div>
      </div>
      {threadOpen && (
        <>
          <PaneTopFill />
          <PaneTopLine top="var(--pane-header)" />
        </>
      )}
      <Outlet />
    </div>
  )
}

/** Today's runs still to come, every agent's, in time order. */
function NextRuns({ agents, now }: { agents: AgentCard[]; now: number }) {
  const end = new Date(now)
  end.setHours(24, 0, 0, 0)
  const runs = agents
    .flatMap((a) => a.jobs.map((j) => ({ a, j })))
    .filter(({ j }) => j.next && j.next < end.getTime())
    .sort((x, y) => x.j.next! - y.j.next!)
  return (
    <section>
      <h2 className="px-1 pb-1.5 text-sm font-medium text-muted-foreground">Next runs today</h2>
      {runs.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">Nothing more today.</p>
      ) : (
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
          {runs.map(({ a, j }) => (
            <a
              key={j.name}
              href={`#job-${j.name}`}
              className="flex shrink-0 items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-sm hover:bg-accent"
              title={`${a.label}: ${j.label}`}
            >
              <span className="font-medium tabular-nums">{whenAt(j.next!, now)}</span>
              <span>
                {j.icon} {j.label}
              </span>
            </a>
          ))}
        </div>
      )}
    </section>
  )
}
