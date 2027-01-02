// An agent on the Agents page: who it is, its limits and, opened, its jobs.
import { Link, useLoaderData, useNavigate, useRouter } from '@tanstack/react-router'
import { ChevronRight, LayoutTemplate, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { askConfirm } from '#/components/Ask'
import { askNocha } from '#/components/threads/NewThread'
import { IconTile } from '#/components/IconTile'
import type { MenuModel } from '#/components/MessageMenu'
import { ReachChips } from '#/components/ReachChips'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { AgentForm } from '#/components/agents/AgentForm'
import { JobRow } from '#/components/agents/JobRow'
import { useChange } from '#/components/agents/use-change'
import { Button } from '#/components/ui/button'
import { removeAgent } from '#/functions/agents'
import type { AgentCard } from '#/functions/agents'
import { dmChannelOf } from '#/lib/dm'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'

export function AgentSection({ a, agents, now, open, onToggle }: { a: AgentCard; agents: AgentCard[]; now: number; open: boolean; onToggle: () => void }) {
  const [editing, setEditing] = useState(false)
  const { change } = useChange()
  const navigate = useNavigate()
  const router = useRouter()
  const project = useLoaderData({ from: '__root__', select: (d) => d?.projects })?.find((p) => p.channel === dmChannelOf(a.id))
  const remove = async () => {
    const jobs = a.jobs.length ? `Its ${a.jobs.length === 1 ? 'job goes' : `${a.jobs.length} jobs go`} to ${agents.find((x) => x.default)?.label ?? 'the default agent'}.` : undefined
    const without = project && `The project ${project.name} will have no agent. Its notes stay, and you can delete it under Projects.`
    if (!(await askConfirm({ title: `Delete ${a.label}?`, body: [without, jobs].filter(Boolean).join(' ') || undefined, action: 'Delete', destructive: true }))) return
    void change(() => removeAgent({ data: a.id }), `Deleted ${a.label}`)
  }
  const model: MenuModel = {
    title: `${a.icon} ${a.label}`,
    actions: [
      { label: 'DM', icon: <MessageCircle />, onSelect: () => void navigate(channelLink(dmChannelOf(a.id))) },
      { label: 'New job', icon: <Plus />, onSelect: () => askNocha(router, a.default ? undefined : a.label) },
      { label: 'Ideas and templates', icon: <LayoutTemplate />, onSelect: () => void navigate({ to: '/new-job', search: { agent: a.id } }) },
      { label: 'Edit…', icon: <Pencil />, onSelect: () => setEditing(true) },
      ...(a.default ? [] : [{ label: 'Delete', icon: <Trash2 />, destructive: true, onSelect: () => void remove() }]),
    ],
    remind: null,
  }
  const failed = a.jobs.filter((j) => j.result === 'failed').length
  return (
    <section id={`agent-${a.id}`} className="scroll-mt-[calc(var(--pane-header)+0.75rem)] rounded-xl border bg-card">
      {editing ? (
        <AgentForm agent={a} onDone={() => setEditing(false)} />
      ) : (
        <RowMenu<HTMLDivElement> model={model}>
        {(ref, menuOpen, more) => (
        // The whole row opens it: the name's button reaches over it all, under the DM and ⋯ buttons.
        <div ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'relative flex items-center gap-3 rounded-xl p-3 transition-colors hover:bg-accent/50')}>
          <IconTile icon={a.icon} seed={a.id} />
          <div className="min-w-0 flex-1">
            <h2 className="flex items-baseline gap-2">
              <button
                type="button"
                data-whole-row
                aria-expanded={open}
                onClick={onToggle}
                className="min-w-0 truncate text-left font-semibold outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                {a.label}
              </button>
              {a.default && <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">default</span>}
              <span className="shrink-0 text-xs text-muted-foreground">
                {a.jobs.length === 0 ? 'No jobs' : a.jobs.length === 1 ? '1 job' : `${a.jobs.length} jobs`}
                {failed > 0 && <span className="text-destructive"> · {failed} failed</span>}
              </span>
            </h2>
            {a.about && <p className="text-sm text-muted-foreground">{a.about}</p>}
            <ReachChips reach={a.reach} whose="agent" />
          </div>
          <div className="relative z-10 flex shrink-0 items-center gap-1">
            <Button asChild size="sm" variant="outline" className="h-8 max-sm:w-8 max-sm:px-0">
              <Link {...channelLink(dmChannelOf(a.id))} aria-label={`DM ${a.label}`} title={`DM ${a.label}`}>
                <MessageCircle /> <span className="max-sm:hidden">DM</span>
              </Link>
            </Button>
            {more}
          </div>
          <ChevronRight aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
        </div>
        )}
        </RowMenu>
      )}
      {open && !editing && (
        <div className="px-3 pt-1.5 pb-3">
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
              <li key={x.text} className={cn(x.wide && 'text-warning-text')}>
                {x.wide ? '⚠️ ' : '· '}
                {x.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-destructive">{a.limitsError}</p>
        )}
      </div>
    </div>
  )
}
