// A job in its agent's list: when it runs and how it went; opened, what can be changed here.
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronRight, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { askConfirm } from '#/components/Ask'
import { JobForm, TimesForm } from '#/components/agents/JobForm'
import { JobTabs } from '#/components/agents/JobTabs'
import { useChange } from '#/components/agents/use-change'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { moveJobTo, removeJob, setJobPaused } from '#/functions/agents'
import type { AgentCard, AgentJob } from '#/functions/agents'
import { runJobNow } from '#/functions/commands'
import { fromNow, whenAt } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { entryWords } from '#/lib/schedule-words'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'

const RESULT: Record<AgentJob['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-success', text: 'OK' },
  failed: { dot: 'bg-destructive', text: 'Failed' },
  running: { dot: 'bg-warning animate-pulse', text: 'Running' },
  limit: { dot: 'bg-warning', text: 'Waiting for usage limit' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}

/** Where a job posts, in words: its own channel, or a thread under a note. */
const postsTo = (j: AgentJob) =>
  'under' in j.post
    ? `posts in #${j.post.channel}, under ${j.post.under.includes('{date}') ? 'the day’s note' : j.post.under}`
    : j.post.kind === 'none'
      ? 'posts nothing'
      : null

export function JobRow({ j, agent, agents, now }: { j: AgentJob; agent: AgentCard; agents: AgentCard[]; now: number }) {
  const [open, setOpen] = useState(false)
  // Linked to (#job-<name>: its channel's menu or About, the calendar): shown opened.
  const linked = useRouterState({ select: (s) => s.location.hash === `job-${j.name}` })
  useEffect(() => {
    if (linked) setOpen(true)
  }, [linked])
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
              <span className={cn(j.result === 'failed' && 'font-medium text-destructive')}>{r.text}</span>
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
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive" disabled={busy} onClick={remove}>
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
          <Link {...channelLink(j.name)} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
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
          <li key={a.text} className={cn(a.wide && 'text-warning-text')}>
            {a.wide ? '⚠ ' : '· '}
            {a.text}
          </li>
        ))}
      </ul>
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
