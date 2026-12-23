import { ModelSelect } from '#/components/ModelSelect'
import { askConfirm } from '#/components/Ask'
import { Link, createFileRoute, useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronRight, Loader2, MessageCircle, MoreHorizontal, Pencil, Plus, RotateCw, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AgentsGuide } from '#/components/AgentsGuide'
import { IconTile } from '#/components/IconTile'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { Select } from '#/components/ui/select'
import { changeAgent, changeJob, createAgent, draftNewAgent, getAgents, limitsAdded, moveJobTo, removeAgent, removeJob, setJobPaused, setJobSchedule } from '#/functions/agents'
import type { AgentCard, AgentJob, Limits } from '#/functions/agents'
import { runJobNow } from '#/functions/commands'
import { getTimerDetail } from '#/functions/schedule'
import type { TimerDetail } from '#/functions/schedule'
import { fromNow, whenAt } from '#/lib/dates'
import { dmChannelOf } from '#/lib/dm'
import { MAX_TIMES, entryWords } from '#/lib/schedule-words'
import { cn } from '#/lib/utils'

// The agents (server/agents.server.ts). At first only the agents, each with DM and New job. Opened, an
// agent shows who it is, its limits and its jobs: every job with its times, its next and last run, and
// what can be changed here (on or paused, its times, its agent, Run now, Edit, Delete); its log and
// prompt when opened. Show all jobs opens every agent, with today's runs on top. New agent below.
export const Route = createFileRoute('/agents')({
  loader: () => getAgents(),
  head: () => ({ meta: [{ title: 'Agents · Nocha' }] }),
  component: AgentsPage,
})

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Runs a change, says so if it fails, and reloads the page's data. */
function useChange() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const change = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await f()
      if (done) toast(done)
      await router.invalidate()
      return true
    } catch (e) {
      toast.error(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, change }
}

function AgentsPage() {
  const { page, now: loadedAt } = Route.useLoaderData()
  const router = useRouter()
  const [now, setNow] = useState(loadedAt)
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
  // A link to a job (#job-<name>: a channel's About, the calendar) opens its agent and goes there.
  const hash = useRouterState({ select: (s) => s.location.hash })
  const linked = agents.find((a) => a.jobs.some((j) => `job-${j.name}` === hash))?.id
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
    <div>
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
            {allOpen && <NextRuns agents={page.agents} now={now} />}
            {page.agents.map((a) => (
              <AgentSection key={a.id} a={a} agents={page.agents} now={now} open={opened.has(a.id)} onToggle={() => toggle(a.id)} />
            ))}
            {adding ? (
              <AgentForm onDone={() => setAdding(false)} />
            ) : (
              <Button variant="outline" className="w-full border-dashed text-muted-foreground" onClick={() => setAdding(true)}>
                <Plus /> New agent
              </Button>
            )}
            {Object.keys(page.errors).length > 0 && (
              <section className="rounded-xl border border-red-300 bg-card p-3 text-xs dark:border-red-900">
                <h2 className="pb-1 font-medium text-red-700 dark:text-red-400">These don't read</h2>
                <ul className="space-y-1">
                  {Object.entries(page.errors).map(([k, why]) => (
                    <li key={k}>
                      <code>{k}</code>: {why}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <AgentsGuide />
          </>
        )}
      </div>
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

function AgentSection({ a, agents, now, open, onToggle }: { a: AgentCard; agents: AgentCard[]; now: number; open: boolean; onToggle: () => void }) {
  const [editing, setEditing] = useState(false)
  const { busy, change } = useChange()
  const remove = async () => {
    const what = a.jobs.length ? `Its ${a.jobs.length === 1 ? 'job goes' : `${a.jobs.length} jobs go`} to ${agents.find((x) => x.default)?.label ?? 'the default agent'}.` : undefined
    if (!(await askConfirm({ title: `Delete ${a.label}?`, body: what, action: 'Delete', destructive: true }))) return
    void change(() => removeAgent({ data: a.id }), `Deleted ${a.label}`)
  }
  const failed = a.jobs.filter((j) => j.result === 'failed').length
  return (
    <section className="rounded-xl border bg-card">
      {editing ? (
        <AgentForm agent={a} onDone={() => setEditing(false)} />
      ) : (
        <div className="space-y-2.5 p-3">
          <div className="flex items-start gap-3">
            <IconTile icon={a.icon} seed={a.id} />
            <div className="min-w-0 flex-1">
              <h2 className="flex items-baseline gap-2">
                <span className="truncate font-semibold">{a.label}</span>
                {a.default && <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">default</span>}
              </h2>
              {a.about && <p className="text-sm text-muted-foreground">{a.about}</p>}
            </div>
            {open && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${a.label}: more`} disabled={busy}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                  {!a.default && (
                    <DropdownMenuItem onSelect={remove} className="text-red-600 dark:text-red-400">
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline" className="h-7">
              <Link to="/c/$channel/{-$thread}" params={{ channel: dmChannelOf(a.id), thread: undefined }} aria-label={`DM ${a.label}`}>
                <MessageCircle /> DM
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-7">
              <Link to="/new-job" search={{ what: undefined, agent: a.id }} aria-label={`New job for ${a.label}`}>
                <Plus /> New job
              </Link>
            </Button>
            <Button variant="ghost" size="sm" className="ml-auto h-7 text-muted-foreground" aria-expanded={open} onClick={onToggle}>
              {a.jobs.length === 0 ? 'No jobs' : a.jobs.length === 1 ? '1 job' : `${a.jobs.length} jobs`}
              {failed > 0 && <span className="text-red-600 dark:text-red-400">· {failed} failed</span>}
              <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
            </Button>
          </div>
        </div>
      )}
      {open && !editing && (
        <div className="px-3 pb-3">
          <AgentFacts a={a} />
        </div>
      )}
      {open && a.jobs.length > 0 && (
        <ul className="divide-y border-t">
          {a.jobs.map((j) => (
            <JobRow key={j.name} j={j} agent={a} agents={agents} now={now} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Who the agent is (its soul) and what its jobs may do (its limits), side by side: the soul is
 *  words it follows, the limits are what's enforced. */
function AgentFacts({ a }: { a: AgentCard }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid gap-2 text-xs sm:grid-cols-2">
      <div className="rounded-lg border bg-background/50 p-2">
        <div className="font-medium text-muted-foreground">Who it is</div>
        {a.soul ? (
          <button type="button" onClick={() => setOpen(!open)} className={cn('mt-0.5 block w-full text-left whitespace-pre-line', !open && 'line-clamp-3')} title={open ? 'Show less' : 'Show all'}>
            {a.soul}
          </button>
        ) : (
          <p className="mt-0.5 text-muted-foreground">No soul yet: Edit to say who it is and how it talks.</p>
        )}
      </div>
      <div className="rounded-lg border bg-background/50 p-2">
        <div className="font-medium text-muted-foreground">What its jobs may do, at most</div>
        {a.limits ? (
          <ul className="mt-0.5 space-y-0.5">
            {a.limitsAccess.map((x) => (
              <li key={x.text} className={cn(x.wide && 'text-amber-700 dark:text-amber-400')}>
                {x.wide ? '⚠️ ' : '· '}
                {x.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-red-600 dark:text-red-400">{a.limitsError}</p>
        )}
      </div>
    </div>
  )
}

const JOB_ONLY = ['job']
const NO_LIMITS: Limits = { web: true, agents: false, shell: false, read: JOB_ONLY, write: JOB_ONLY, commands: [] }

/** Notes places (notes, notes:<folder>) in a limit, as the form shows them. */
type NotesAccess = { all: boolean; folders: string }
const notesOf = (places: string[]): NotesAccess => ({
  all: places.includes('notes'),
  folders: places
    .filter((p) => p.startsWith('notes:'))
    .map((p) => p.slice(6))
    .join(', '),
})
const placesOf = (others: string[], n: NotesAccess) => [
  ...others.filter((p) => !p.startsWith('notes')),
  ...(n.all
    ? ['notes']
    : n.folders
        .split(',')
        .map((f) => f.trim().replace(/^\/+|\/+$/g, ''))
        .filter(Boolean)
        .map((f) => `notes:${f}`)),
]
const SOUL_HINT = `Who I am: a patient tutor who teaches in small steps.
How I talk: plain words, short, no emoji.
What I care about: that you try first; sources for every claim.
Who you are, to me: you learn best from examples.`

/** New agent (no `agent`), or an agent's name, icon, what it's for, soul and limits. Widening the
 *  limits is said in plain words and asked first. */
function AgentForm({ agent, onDone }: { agent?: AgentCard; onDone: () => void }) {
  const [label, setLabel] = useState(agent?.label ?? '')
  const [icon, setIcon] = useState(agent?.icon ?? '🤖')
  const [about, setAbout] = useState(agent?.about ?? '')
  const [soul, setSoul] = useState(agent?.soul ?? '')
  const [model, setModel] = useState(agent?.model ?? '')
  const base = agent?.limits ?? NO_LIMITS
  const [lim, setLim] = useState(base)
  const [read, setRead] = useState(notesOf(base.read))
  const [write, setWrite] = useState(notesOf(base.write))
  const [commands, setCommands] = useState(base.commands.join(', '))
  const { busy, change } = useChange()
  // New agent: say who it should be, and Claude (with no tools) drafts it all here, limits included.
  const [describe, setDescribe] = useState('')
  const [drafting, setDrafting] = useState(false)
  const draft = async () => {
    setDrafting(true)
    try {
      const d = await draftNewAgent({ data: describe })
      setLabel(d.label)
      setIcon(d.icon || '🤖')
      setAbout(d.about)
      setSoul(d.soul)
      setLim(d.limits)
      setRead(notesOf(d.limits.read))
      setWrite(notesOf(d.limits.write))
      setCommands(d.limits.commands.join(', '))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setDrafting(false)
    }
  }
  const limits = (): Limits => ({
    ...lim,
    read: placesOf(lim.read.length ? lim.read : JOB_ONLY, read),
    write: placesOf(lim.write.length ? lim.write : JOB_ONLY, write),
    commands: commands
      .split(',')
      .map((c) => c.trim().replace(/\s+/g, ' '))
      .filter(Boolean),
  })
  const save = async () => {
    const l = limits()
    const added = await limitsAdded({ data: { id: agent?.id ?? null, limits: l } }).catch(() => null)
    if (added?.beyond.length) {
      const who = label.trim() || 'this agent'
      const ok = await askConfirm({
        title: `Widen ${who}’s limits?`,
        body: `Every job of ${who} could then use:\n\n• ${added.beyond.join('\n• ')}`,
        action: 'Widen',
      })
      if (!ok) return
    }
    const fields = { label, icon, about, soul, model, limits: l }
    const done = await change(
      () => (agent ? changeAgent({ data: { id: agent.id, fields } }) : createAgent({ data: fields })),
      agent ? undefined : `Made ${label.trim()}: give it a job`,
    )
    if (done) onDone()
  }
  const input = 'mt-1 w-full rounded-md border bg-background px-3 py-1.5'
  const check = 'flex items-start gap-2'
  const notesField = (what: string, n: NotesAccess, set: (n: NotesAccess) => void) => (
    <div>
      <span className="text-xs text-muted-foreground">Notes its jobs may {what}</span>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
        <label className={check}>
          <input type="checkbox" checked={n.all} onChange={(e) => set({ ...n, all: e.target.checked })} className="mt-1" />
          <span>All my notes {n.all && <span className="text-amber-700 dark:text-amber-400">⚠️ (a job with the web still can’t)</span>}</span>
        </label>
        {!n.all && (
          <input
            value={n.folders}
            onChange={(e) => set({ ...n, folders: e.target.value })}
            placeholder="Folders, e.g. Study, Topics (none: no notes)"
            className="min-w-48 flex-1 rounded-md border bg-background px-2 py-1"
          />
        )}
      </div>
    </div>
  )
  return (
    <div className={cn('space-y-3 p-3 text-sm', !agent && 'rounded-xl border bg-card')}>
      <h2 className="font-medium">{agent ? `Edit ${agent.label}` : 'New agent'}</h2>
      {!agent && (
        <div className="space-y-2 rounded-lg border border-dashed p-3">
          <span className="text-xs text-muted-foreground">Describe it to have the rest below drafted for you to check. Or fill it in yourself.</span>
          <textarea
            value={describe}
            onChange={(e) => setDescribe(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="A running coach who plans my week from my training notes and keeps me honest."
            className={cn(input, 'py-2')}
          />
          <Button size="sm" variant="outline" onClick={draft} disabled={drafting || busy || !describe.trim()}>
            {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />} {drafting ? 'Drafting…' : 'Draft it'}
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        <label className="w-16">
          <span className="text-xs text-muted-foreground">Icon</span>
          <input value={icon} onChange={(e) => setIcon(e.target.value)} className={cn(input, 'px-2 text-center')} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-muted-foreground">Name</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Tutor" className={input} autoFocus={!agent} />
        </label>
      </div>
      <label className="block">
        <span className="text-xs text-muted-foreground">What it's for</span>
        <input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={200} placeholder="Teaches me a little every morning" className={input} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">
          Who it is: its soul, read first in every run of its jobs. Words it follows, not permissions (those are below).
        </span>
        <textarea value={soul} onChange={(e) => setSoul(e.target.value)} rows={5} maxLength={6000} placeholder={SOUL_HINT} className={cn(input, 'py-2')} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">Model, for its jobs and your messages with it</span>
        <ModelSelect value={model} onChange={setModel} className="mt-1 px-3" />
      </label>
      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">What its jobs may do, at most (each job’s own rules must fit inside)</legend>
        <p className="text-xs text-muted-foreground">Every job may always read and write its own folder.</p>
        <label className={check}>
          <input type="checkbox" checked={lim.web} onChange={(e) => setLim({ ...lim, web: e.target.checked })} className="mt-1" />
          <span>Search and read the web</span>
        </label>
        {notesField('read', read, setRead)}
        {notesField('write', write, setWrite)}
        <label className="block">
          <span className="text-xs text-muted-foreground">Commands its jobs may run (Nocha’s tools or programs, e.g. video-search, cargo)</span>
          <input value={commands} onChange={(e) => setCommands(e.target.value)} placeholder="None" className={input} disabled={lim.shell} />
        </label>
        <label className={check}>
          <input type="checkbox" checked={lim.shell} onChange={(e) => setLim({ ...lim, shell: e.target.checked })} className="mt-1" />
          <span>
            Any command{' '}
            {lim.shell && <span className="text-amber-700 dark:text-amber-400">⚠️ a command can read any file this account can, and reach the network</span>}
          </span>
        </label>
        <label className={check}>
          <input type="checkbox" checked={lim.agents} onChange={(e) => setLim({ ...lim, agents: e.target.checked })} className="mt-1" />
          <span>Start helper agents (with the same rules)</span>
        </label>
      </fieldset>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy || !label.trim()}>
          {agent ? 'Save' : 'Make it'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

const RESULT: Record<AgentJob['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-emerald-500', text: 'OK' },
  failed: { dot: 'bg-red-500', text: 'Failed' },
  running: { dot: 'bg-amber-500 animate-pulse', text: 'Running' },
  limit: { dot: 'bg-amber-500', text: 'Waiting for usage limit' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}

/** Where a job posts, in words: its own channel, or a thread under a note. */
const postsTo = (j: AgentJob) =>
  'under' in j.post
    ? `posts in #${j.post.channel}, under ${j.post.under.includes('{date}') ? 'the day’s note' : j.post.under}`
    : j.post.kind === 'none'
      ? 'posts nothing'
      : null

function JobRow({ j, agent, agents, now }: { j: AgentJob; agent: AgentCard; agents: AgentCard[]; now: number }) {
  const [open, setOpen] = useState(false)
  const r = RESULT[j.result]
  const off = j.paused || !j.schedule.length
  return (
    <li id={`job-${j.name}`} className="scroll-mt-16">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', r.dot)} title={r.text} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('truncate font-medium', off && 'text-muted-foreground')}>
              {j.icon} {j.label}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{j.paused ? 'paused' : j.schedule.length ? j.schedule.map(entryWords).join(' · ') : 'off'}</span>
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
            <span>
              Next: {j.next ? <span className="text-foreground">{whenAt(j.next, now)}</span> : '—'}
              {j.next && ` (${fromNow(j.next, now)})`}
            </span>
            <span>
              Last: {j.last ? `${whenAt(j.last, now)} · ` : ''}
              <span className={cn(j.result === 'failed' && 'font-medium text-red-600 dark:text-red-400')}>{r.text}</span>
            </span>
            {postsTo(j) && <span>{postsTo(j)}</span>}
          </span>
        </span>
        <ChevronRight className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && <JobDetail j={j} agent={agent} agents={agents} />}
    </li>
  )
}

function JobDetail({ j, agent, agents }: { j: AgentJob; agent: AgentCard; agents: AgentCard[] }) {
  const { busy, change } = useChange()
  const [editTimes, setEditTimes] = useState(false)
  const [editing, setEditing] = useState(false)
  const remove = async () => {
    const body = 'It stops running. Its channel and posts stay, and its files are kept in the data folder (state/deleted-jobs).'
    if (!(await askConfirm({ title: `Delete ${j.label}?`, body, action: 'Delete', destructive: true }))) return
    void change(() => removeJob({ data: j.name }), `Deleted ${j.label}`)
  }
  return (
    <div className="space-y-3 px-3 pb-3 pl-8.5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          disabled={busy}
          onClick={() => void change(() => setJobPaused({ data: { job: j.name, paused: !j.paused } }), j.paused ? `${j.label} runs on its times again` : `Paused ${j.label}`)}
        >
          {j.paused ? 'Resume' : 'Pause'}
        </Button>
        {j.result !== 'running' && <RunNow job={j.name} />}
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setEditTimes(!editTimes)}>
          Change times
        </Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setEditing(!editing)}>
          <Pencil /> Edit
        </Button>
        {j.result !== 'running' && (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-600 dark:text-red-400" disabled={busy} onClick={remove}>
            <Trash2 /> Delete
          </Button>
        )}
        {agents.length > 1 && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            Agent
            <Select
              label={`Move ${j.label} to another agent`}
              value={agent.id}
              disabled={busy}
              onChange={(to) => {
                const target = agents.find((a) => a.id === to)
                if (to !== agent.id) void change(() => moveJobTo({ data: { job: j.name, agent: to } }), `${j.label} is ${target?.label ?? to}'s now`)
              }}
              options={agents.map((a) => ({ value: a.id, label: `${a.icon} ${a.label}` }))}
              className="h-7"
            />
          </span>
        )}
        {j.post.kind === 'channel' && (
          <Link to="/c/$channel/{-$thread}" params={{ channel: j.name, thread: undefined }} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Open its channel
          </Link>
        )}
      </div>
      {editTimes && <TimesForm j={j} onDone={() => setEditTimes(false)} />}
      {editing && <JobForm j={j} onDone={() => setEditing(false)} />}
      <Access j={j} />
      {!editing && <JobTabs j={j} />}
    </div>
  )
}

/** What a job may do (its rules in plain words); ⚠ what reaches past the job. */
function Access({ j }: { j: AgentJob }) {
  if (!j.access.length) return null
  return (
    <div className="text-xs">
      <h3 className="pb-1 font-medium">What it may do</h3>
      <ul className="space-y-0.5 text-muted-foreground">
        {j.access.map((a) => (
          <li key={a.text} className={cn(a.wide && 'text-amber-700 dark:text-amber-400')}>
            {a.wide ? '⚠ ' : '· '}
            {a.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A job's name, icon, standing instructions and, when it's its own, its prompt. What it may do isn't
 *  changed here. */
function JobForm({ j, onDone }: { j: AgentJob; onDone: () => void }) {
  const [label, setLabel] = useState(j.label)
  const [icon, setIcon] = useState(j.icon)
  const [instructions, setInstructions] = useState(j.instructions)
  // Its own prompt.md, loaded with the form; null until then (and for a template's).
  const [prompt, setPrompt] = useState<string | null>(null)
  const { busy, change } = useChange()
  useEffect(() => {
    if (!j.ownPrompt) return
    getTimerDetail({ data: j.name }).then(
      (d) => setPrompt(d.prompt.find((f) => f.file === 'prompt.md')?.text.trim() ?? null),
      (e) => toast.error(errorText(e)),
    )
  }, [j.name, j.ownPrompt])
  const save = async () => {
    const fields = { label, icon, instructions, ...(prompt === null ? {} : { prompt }) }
    if (await change(() => changeJob({ data: { job: j.name, fields } }), `Saved ${label.trim()}`)) onDone()
  }
  const input = 'mt-1 w-full rounded-md border bg-background px-3 py-1.5'
  return (
    <div className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="flex gap-2">
        <label className="w-16">
          <span className="text-xs text-muted-foreground">Icon</span>
          <input value={icon} onChange={(e) => setIcon(e.target.value)} className={cn(input, 'px-2 text-center')} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-muted-foreground">
            Name{j.template === 'study' && ' (a study topic keeps its name: its notes go by it)'}
          </span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} disabled={j.template === 'study'} className={input} />
        </label>
      </div>
      <label className="block">
        <span className="text-xs text-muted-foreground">Your instructions: what to stress or skip, how long, in what style. Read in every run.</span>
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={5} className={cn(input, 'py-2')} />
      </label>
      {j.ownPrompt && (
        <label className="block">
          <span className="text-xs text-muted-foreground">What it does (its prompt)</span>
          <textarea
            value={prompt ?? ''}
            disabled={prompt === null}
            onChange={(e) => setPrompt(e.target.value)}
            rows={10}
            className={cn(input, 'py-2 font-mono text-xs')}
          />
        </label>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy || !label.trim() || (j.ownPrompt && prompt === null)}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** A job's times (at most MAX_TIMES, an hour apart: bin/agent checks them as the scheduler reads them). */
function TimesForm({ j, onDone }: { j: AgentJob; onDone: () => void }) {
  const [times, setTimes] = useState<string[]>(j.schedule.length ? j.schedule : ['07:00'])
  const { busy, change } = useChange()
  const save = async () => {
    const ok = await change(() => setJobSchedule({ data: { job: j.name, times } }), `${j.label}: ${times.filter((t) => t.trim()).map(entryWords).join(' · ') || 'off'}`)
    if (ok) onDone()
  }
  return (
    <div className="space-y-2 rounded-lg bg-muted p-2 text-xs">
      <p className="text-muted-foreground">
        A time a day (<code>07:30</code>), on some days (<code>Mon..Fri 06:00</code>, <code>Sat,Sun 09:00</code>). At most {MAX_TIMES}, an hour apart. None: off.
      </p>
      {times.map((t, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={t}
            onChange={(e) => setTimes(times.map((x, k) => (k === i ? e.target.value : x)))}
            className="w-44 rounded-md border bg-background px-2 py-1 font-mono"
            aria-label={`Time ${i + 1}`}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Remove this time" onClick={() => setTimes(times.filter((_, k) => k !== i))}>
            <X />
          </Button>
          {t.trim() && <span className="text-muted-foreground">{entryWords(t.trim())}</span>}
        </div>
      ))}
      <div className="flex gap-2">
        {times.length < MAX_TIMES && (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setTimes([...times, '07:00'])}>
            <Plus /> A time
          </Button>
        )}
        <Button size="sm" className="h-7 text-xs" onClick={save} disabled={busy}>
          Save
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** Starts a job now, as /run does; the row shows it running at the next reload. */
function RunNow({ job }: { job: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-7 px-2 text-xs"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          const r = await runJobNow({ data: job })
          toast(`Started ${r.label}: it posts when it’s done`)
          setTimeout(() => void router.invalidate(), 1500)
        } catch (e) {
          toast.error(errorText(e))
        } finally {
          setBusy(false)
        }
      }}
    >
      Run now
    </Button>
  )
}

type Tab = 'log' | 'prompt'

const PRE = 'max-h-72 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug whitespace-pre-wrap break-words'

/** Its last run's log, and its prompt (its own or its template's, and its instructions), loaded when opened. */
function JobTabs({ j }: { j: AgentJob }) {
  const [tab, setTab] = useState<Tab>('log')
  const [detail, setDetail] = useState<TimerDetail | { error: string } | null>(null)
  useEffect(() => {
    if (tab === 'log' || detail) return
    getTimerDetail({ data: j.name }).then(setDetail, (e) => setDetail({ error: errorText(e) }))
  }, [tab, detail, j.name])
  return (
    <div className="space-y-2">
      <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
        {(
          [
            ['log', 'Last run'],
            ['prompt', 'Prompt'],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn('rounded-md px-2.5 py-1', tab === k ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'log' ? (
        <pre className={PRE}>{j.log.length ? j.log.join('\n') : 'No log lines.'}</pre>
      ) : !detail ? (
        <p className="px-1 text-xs text-muted-foreground">Loading…</p>
      ) : 'error' in detail ? (
        <p className="px-1 text-xs text-red-600 dark:text-red-400">Couldn't load it: {detail.error}</p>
      ) : detail.prompt.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">No prompt.md.</p>
      ) : (
        <>
          {detail.prompt.map((f) => (
            <div key={f.file} className="space-y-1">
              <div className="px-1 text-xs text-muted-foreground">
                <code>{f.file}</code>
                {f.shared && (
                  <>
                    {' '}
                    · shared, from <code>{f.shared}</code>
                  </>
                )}
              </div>
              <pre className={PRE}>{f.text.trim() || '(empty)'}</pre>
            </div>
          ))}
          <p className="px-1 text-xs text-muted-foreground">To change what it does, ask in a thread under one of its posts, or in its agent's DM.</p>
        </>
      )}
    </div>
  )
}
