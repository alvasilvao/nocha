// A channel's About panel, opened from its header: who posts in it, when they run, and what Claude
// may do there, on a schedule and in a thread (server/channel-about.server.ts reads it all from the
// jobs' files and the vault's rules). The header's name and its ⓘ both open it; the ⓘ shows the next
// run. In a DM it starts with the agent's card, which scrolls away in the DM itself.
import { Link } from '@tanstack/react-router'
import { ChevronRight, Info } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AgentIntro } from '#/components/AgentIntro'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { getChannelAbout } from '#/functions/channel-about'
import type { ChannelAbout as About, ChannelJob, RuleSummary } from '#/functions/channel-about'
import { getTimerDetail } from '#/functions/schedule'
import type { TimerDetail } from '#/functions/schedule'
import { fromNow, hm, whenAt } from '#/lib/dates'
import { agentOfDm } from '#/lib/dm'
import { cn } from '#/lib/utils'
import { useAssistant } from '#/hooks/use-assistant'

/** `of`: the channel it's about. */
type Loaded = { of: string; about: About | null; now: number }

const RESULT: Record<NonNullable<ChannelJob['timer']>['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-success', text: 'OK' },
  failed: { dot: 'bg-destructive', text: 'Failed' },
  running: { dot: 'bg-warning animate-pulse', text: 'Running' },
  limit: { dot: 'bg-warning', text: 'Waiting for usage limit' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}

type ButtonProps = { channelId: string; name: string; icon: string; open: boolean; onOpenChange: (open: boolean) => void }

/**
 * The header's button: "next 21:00" when a job of the channel has a next run, and the panel.
 * `open` is the header's, whose name opens the panel too.
 */
export function ChannelAboutButton({ channelId, name, icon, open, onOpenChange }: ButtonProps) {
  // name: '#italian', or a DM's agent ('Assistant'), as the header shows it.
  const agent = agentOfDm(channelId)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  // Another channel's, until this one's answer comes: not shown.
  const data = loaded?.of === channelId ? loaded : null
  // Asked again each time it opens or closes: a job may have run since.
  useEffect(() => {
    let here = true
    getChannelAbout({ data: channelId }).then(
      (r) => here && setLoaded({ ...r, of: channelId }),
      // Not read: what was there stays; nothing there, the panel says so.
      () => here && setLoaded((was) => (was?.of === channelId ? was : { of: channelId, about: null, now: Date.now() })),
    )
    return () => {
      here = false
    }
  }, [channelId, open])
  const next = data?.about ? soonest(data.about) : null
  return (
    <>
      <button
        type="button"
        aria-label={`About ${name}`}
        title={`About ${name}`}
        onClick={() => onOpenChange(true)}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {next && (
          <span className="tabular-nums" title={new Date(next).toLocaleString()}>
            next {next - Date.now() < 86_400_000 ? hm(new Date(next)) : whenAt(next, Date.now())}
          </span>
        )}
        <Info className="size-4" />
      </button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent variant="sheet" onOpenAutoFocus={(e) => e.preventDefault()} className="gap-0 p-4 md:max-w-lg">
          <DialogTitle className={agent === null ? 'pr-10 pb-1' : 'sr-only'}>
            {icon} {name}
          </DialogTitle>
          <DialogDescription className="sr-only">Who posts in this channel, when, and what may be done here.</DialogDescription>
          {agent !== null && (
            <div className="[&>section]:px-0">
              <AgentIntro id={agent} who={{ label: name, icon }} empty={false} />
            </div>
          )}
          {!data ? (
            <p className="py-4 text-sm text-muted-foreground">Loading…</p>
          ) : !data.about ? (
            <p className="py-4 text-sm text-muted-foreground">Couldn’t read this channel.</p>
          ) : (
            <AboutBody about={data.about} now={data.now} name={name} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function soonest(about: About) {
  const next = about.jobs.map((j) => j.timer?.next).filter((n): n is number => !!n)
  return next.length ? Math.min(...next) : null
}

const H = 'pt-4 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase'

/** name: as the header shows it; for a DM, its agent ('Tutor'). */
function AboutBody({ about, now, name }: { about: About; now: number; name: string }) {
  const assistant = useAssistant().label
  return (
    <div className="text-sm">
      {about.folder && (
        <p className="text-xs text-muted-foreground">
          Its posts are notes in <code>{about.folder}/</code>.
        </p>
      )}
      {about.kind === 'jobs' && (
        <>
          <h3 className={H}>Posted by</h3>
          <div className="space-y-2">
            {about.jobs.map((j) => (
              <JobCard key={`${j.job}-${j.how}`} j={j} now={now} />
            ))}
          </div>
        </>
      )}
      <h3 className={H}>{about.kind === 'agent' ? `${name} here` : 'Replies in a thread'}</h3>
      <p className="pb-2 text-xs text-muted-foreground">
        {about.kind === 'agent'
          ? `${name === assistant ? `${name}, your default agent,` : name} answers each question in its thread. It reads your notes, and writes only where its limits on the Agents page allow. It knows its jobs and their latest posts, and changes a job's prompt, instructions or times when you ask; its own instructions are on the Agents page.`
          : about.kind === 'jobs'
            ? "The job answers, continuing the run that wrote the post. It changes its own files only when you ask (listed above), and your notes as every conversation may (below). A job with the web sees and changes only its own notes here, not the rest of yours:"
            : about.folder
              ? 'No job posts here: a thread is just your notes on a post. Nothing answers.'
              : 'No job posts here: messages come from scripts on this machine. Nothing answers.'}
      </p>
      {about.kind !== 'notes' && <Rules r={about.vaultRules} />}
      <p className="pt-4 text-xs text-muted-foreground">
        Every conversation (a thread, a DM) follows the vault's rules, <code>~/notes/.claude/</code>; a scheduled run
        follows only its job's, <code>jobs/&lt;job&gt;/.claude/settings.json</code>.
      </p>
    </div>
  )
}

function JobCard({ j, now }: { j: ChannelJob; now: number }) {
  const t = j.timer
  const r = t ? RESULT[t.result] : null
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{j.label}</span>
        <code className="truncate text-xs text-muted-foreground">{j.job}</code>
        {t && !t.enabled && <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">off</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {j.how === 'posts' ? 'Posts its results here.' : <>Writes in the thread under each <code>{j.under?.replace('{date}', 'YYYY-MM-DD')}</code> post.</>}
      </p>
      {t && (
        <dl className="mt-2 space-y-1 text-xs">
          <Row k="When">{t.when.length ? t.when.join(' · ') : 'off'}</Row>
          {t.next && (
            <Row k="Next">
              <span className="tabular-nums">
                {whenAt(t.next, now)} <span className="text-muted-foreground">({fromNow(t.next, now)})</span>
              </span>
            </Row>
          )}
          {r && (
            <Row k="Last">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className={cn('size-2 rounded-full', r.dot)} />
                {t.last ? `${whenAt(t.last, now)} ·` : ''}
                <span className={cn(t.result === 'failed' && 'font-medium text-destructive')}>{r.text}</span>
              </span>
            </Row>
          )}
        </dl>
      )}
      <div className="mt-2 border-t pt-2 text-xs">
        <p className="pb-1 font-medium">On its own (scheduled)</p>
        <Rules r={j.runRules} />
        <p className="pt-1 text-muted-foreground">It writes only there: the system enforces it.</p>
        <p className="pt-2 pb-1 font-medium">In a thread, when you ask</p>
        <p className="text-muted-foreground">
          {j.replyFiles.length ? (
            <>
              Changes {j.replyFiles.map((f, i) => (
                <span key={f}>
                  {i > 0 && ', '}
                  <code>{f}</code>
                </span>
              ))}
              , and your notes (below).
            </>
          ) : (
            'Nothing in the job; your notes (below).'
          )}
        </p>
      </div>
      <Instructions job={j.job} />
    </div>
  )
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-14 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  )
}

/** A permission list in plain words. */
function Rules({ r }: { r: RuleSummary }) {
  const list = (xs: string[]) => (xs.length ? xs.join(', ') : 'nothing')
  return (
    <dl className="space-y-1 rounded-lg bg-muted p-2 text-xs">
      <Row k="Web">{r.web ? 'searches and reads pages' : 'no'}</Row>
      <Row k="Reads">{list(r.reads)}</Row>
      <Row k="Writes">
        {list(r.writes)}
        {r.except.length > 0 && <span className="text-muted-foreground"> · never {r.except.join(', ')}</span>}
      </Row>
      <Row k="Runs">
        {r.anyCommand ? 'any command' : r.commands.length ? r.commands.map((c) => <code key={c} className="mr-2">{c}</code>) : 'no commands'}
      </Row>
      {r.calendar && <Row k="Calendar">today’s events, titles and times</Row>}
      {r.agents && <Row k="Helpers">may start helper agents</Row>}
    </dl>
  )
}

/** The job's prompt (and topic), loaded when opened; the Agents page has the rest. */
function Instructions({ job }: { job: string }) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<TimerDetail | { error: string } | null>(null)
  useEffect(() => {
    if (!open || detail) return
    getTimerDetail({ data: job }).then(setDetail, (e) => setDetail({ error: e instanceof Error ? e.message : String(e) }))
  }, [open, detail, job])
  return (
    <div className="mt-2 border-t pt-2 text-xs">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 font-medium">
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} /> Instructions
        </button>
        <Link to="/agents" hash={`job-${job}`} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
          On Agents
        </Link>
      </div>
      {open &&
        (!detail ? (
          <p className="pt-1 text-muted-foreground">Loading…</p>
        ) : 'error' in detail ? (
          <p className="pt-1 text-destructive">Couldn't load it: {detail.error}</p>
        ) : (
          detail.prompt.map((f) => (
            <div key={f.file} className="pt-2">
              <div className="pb-1 text-muted-foreground">
                <code>{f.file}</code>
                {f.shared && (
                  <>
                    {' '}
                    · shared, from <code>{f.shared}</code>
                  </>
                )}
              </div>
              <pre className="max-h-60 overflow-auto rounded-lg bg-muted p-2 text-[11px] leading-snug break-words whitespace-pre-wrap">
                {f.text.trim() || '(empty)'}
              </pre>
            </div>
          ))
        ))}
    </div>
  )
}
