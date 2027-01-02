import { DEFAULT_AGENT } from '#/lib/dm'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Check, ChevronRight, Loader2, MessageCircle, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ConnectorChoice } from '#/components/ConnectorSettings'
import { askNocha } from '#/components/threads/NewThread'
import { JobZone } from '#/components/agents/JobZone'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { RunWatch } from '#/components/RunWatch'
import { Button } from '#/components/ui/button'
import { TimeField } from '#/components/ui/date-time'
import { getAiStatus } from '#/functions/ai-login'
import { Gallery } from '#/components/Gallery'
import { getStarter } from '#/functions/starter'
import { createCustomJob, createNewJob, customJobNeeds, getNewJobPage, newJobNeeds } from '#/functions/new-job'
import type { JobTemplate } from '#/functions/new-job'
import type { Limits } from '#/functions/agents'
import { DAYS, MAX_TIMES, formatEntry, ordinal, parseEntry, timesWords } from '#/lib/schedule-words'
import type { Day, Slot } from '#/lib/schedule-words'
import { cn } from '#/lib/utils'
import { channelLink } from '#/lib/channel-link'

// New job, made here: ideas from the gallery (one answer, and its first run starts at once), the templates, or one
// written by hand; its card has every field and says what it may do. Saying what you want is for Nocha's DM
// (Ask Nocha, on top). Nothing is made until Create; then run it now and watch it (server/new-job.server.ts).
export const Route = createFileRoute('/new-job')({
  validateSearch: (s: Record<string, unknown>): { agent?: string; idea?: string; template?: string } => ({
    // Chosen already, by a link: a gallery idea, or a template.
    idea: typeof s.idea === 'string' ? s.idea : undefined,
    template: typeof s.template === 'string' ? s.template : undefined,
    // New job for an agent (the Agents page); none: the default agent.
    agent: typeof s.agent === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(s.agent) ? s.agent : undefined,
  }),
  loader: async () => {
    const [page, starter] = await Promise.all([getNewJobPage(), getStarter()])
    return { ...page, starter }
  },
  head: () => ({ meta: [{ title: 'New job · Nocha' }] }),
  component: NewJob,
})

/** A job from a template, or (custom) one of my own: its prompt and rules, no template. */
type Custom = { prompt: string; rules: Limits }
type Form = { template: JobTemplate | null; custom: Custom | null; label: string; icon: string; slots: Slot[]; timezone: string; instructions: string; web: boolean }
/** The job being made; its number changes with every new one, so it starts afresh. */
type Card = { form: Form; n: number }
const OWN_RULES: Limits = { web: false, agents: false, shell: false, read: ['job'], write: ['job:data'], commands: [] }

const slotsOf = (schedule: string[]) => {
  const s = schedule.map(parseEntry).filter((x): x is Slot => !!x)
  return s.length ? s : [{ days: [...DAYS], time: '07:00' }]
}

function NewJob() {
  const { templates, ideas, starter } = Route.useLoaderData()
  const { agent, idea, template } = Route.useSearch()
  const router = useRouter()
  const [card, setCard] = useState<Card | null>(null)
  const [made, setMade] = useState<{ name: string; label: string; fromIdea: boolean } | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const count = useRef(0)

  const show = (form: Form) => setCard({ form, n: ++count.current })

  const fromTemplate = (t: JobTemplate) =>
    show({ template: t, custom: null, label: t.label, icon: t.icon, slots: slotsOf(t.schedule), timezone: '', instructions: '', web: t.web })

  // A job of my own, to write: no template, its prompt and rules are mine.
  const ownJob = () =>
    show({ template: null, custom: { prompt: '', rules: OWN_RULES }, label: '', icon: '🤖', slots: slotsOf([]), timezone: '', instructions: '', web: false })

  /** Chosen below: its card is up top. */
  const choose = (pick: () => void) => {
    pick()
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }

  useEffect(() => {
    const t = templates.find((x) => x.name === template)
    if (t) choose(() => fromTemplate(t))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page is asked for another template: choosing and editing here are mine
  }, [template])

  return (
    <div>
      <PaneHeader title="New job" icon={<Sparkles />} />
      <div className="mx-auto max-w-2xl space-y-8 px-4 py-6 pb-[30vh] text-sm">
        {made ? (
          <Made name={made.name} label={made.label} autoStart={made.fromIdea} />
        ) : (
          <>
            <div ref={top} className="scroll-mt-16 space-y-3">
              {card ? (
                <Review
                  key={card.n}
                  form={card.form}
                  setForm={(form) => setCard({ ...card, form })}
                  agent={agent}
                  onMade={(name) => setMade({ name, label: `${card.form.icon} ${card.form.label}`, fromIdea: false })}
                />
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <h2 className="text-base font-semibold">Something of your own?</h2>
                    <p className="text-muted-foreground">Tell Nocha what you want done and when. It sets it up, or asks you first.</p>
                  </div>
                  <Button size="sm" onClick={() => askNocha(router, agent === DEFAULT_AGENT.id ? undefined : agent)}>
                    <MessageCircle /> Ask Nocha
                  </Button>
                </div>
              )}
            </div>

            {ideas.length > 0 && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold text-muted-foreground">Ideas</h2>
                <Gallery ideas={ideas} initial={idea} agent={agent} onMade={(name, label) => setMade({ name, label, fromIdea: true })} />
              </section>
            )}

            <details className="group" open={ideas.length === 0 || undefined}>
              <summary className="flex cursor-pointer list-none items-center gap-1 px-1 text-xs font-semibold text-muted-foreground">
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> Templates, or write it yourself
              </summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {templates.map((t) => (
                  <button key={t.name} type="button" onClick={() => choose(() => fromTemplate(t))} className="rounded-lg border bg-card p-2 text-left hover:bg-accent">
                    <div className="font-medium">
                      {t.icon} {t.name}
                      {t.needsNotes && <span className="ml-1 text-xs font-normal text-muted-foreground">· uses your notes</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{t.summary}</div>
                  </button>
                ))}
                <button type="button" onClick={() => choose(() => ownJob())} className="rounded-lg border border-dashed bg-card p-2 text-left hover:bg-accent">
                  <div className="font-medium">✍️ Write it yourself</div>
                  <div className="text-xs text-muted-foreground">What it does every run, and exactly what it may do.</div>
                </button>
              </div>
            </details>

            {/* New job for an agent is that agent's one job, not your day. */}
            {!agent && starter.missing.length > 0 && (
              <Link to="/superpower" className="block rounded-xl border bg-card p-4 hover:bg-accent">
                <span className="font-medium">⚡ Superpower your notes</span>
                <span className="block text-muted-foreground">The jobs Nocha comes with, all at once: the ones you don’t have yet.</span>
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Where a job's results go; a job of your own posts in its channel. */
function postWords(post: JobTemplate['post'] | undefined) {
  if (post?.kind === 'thread') return `It posts as a reply in ~${post.channel}, under the day’s note.`
  if (post?.kind === 'none') return 'It posts nothing.'
  return 'It posts its result in its own channel.'
}

/** The job before it's made: every field, and what it may do. */
function Review({
  form,
  setForm,
  onMade,
  agent,
}: {
  form: Form
  setForm: (f: Form) => void
  onMade: (name: string) => void
  agent?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()
  const set = (p: Partial<Form>) => setForm({ ...form, ...p })
  const setSlot = (i: number, p: Partial<Slot>) => set({ slots: form.slots.map((s, j) => (j === i ? { ...s, ...p } : s)) })
  const entries = form.slots.filter((s) => s.days.length).map(formatEntry)

  // What it needs past its agent's limits: asked before anything is widened (only I widen them).
  const [needs, setNeeds] = useState<{ beyond: string[]; agent: string } | null>(null)
  const create = async (widen = false) => {
    setBusy(true)
    setError(null)
    try {
      const own = form.custom ? { ...form.custom, rules: { ...form.custom.rules, web: form.web } } : null
      if (!widen) {
        const n = own
          ? await customJobNeeds({ data: { rules: own.rules, agent } })
          : await newJobNeeds({ data: { template: form.template!.name, web: form.web, agent } })
        if (n.beyond.length) {
          setNeeds(n)
          return
        }
      }
      setNeeds(null)
      const { name } = own
        ? await createCustomJob({
            data: { label: form.label, icon: form.icon, schedule: entries, timezone: form.timezone, prompt: own.prompt, instructions: form.instructions, rules: own.rules, agent, widen },
          })
        : await createNewJob({
            data: { template: form.template!.name, label: form.label, icon: form.icon, schedule: entries, timezone: form.timezone, instructions: form.instructions, web: form.web, agent, widen },
          })
      onMade(name)
      void router.invalidate()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const words = entries.length ? timesWords(entries, form.timezone) : 'Pick at least one day.'
  const plain = form.template ? (form.web ? form.template.access : form.template.accessNoWeb) : []

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <IconTile icon={form.icon || '🤖'} seed={form.label} />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{form.label || 'A job of your own'}</h3>
          <p className="text-muted-foreground">{words}</p>
          <p className="text-xs text-muted-foreground">{form.template ? `From the ${form.template.name} template` : 'A job of its own'}</p>
        </div>
      </div>

      <div className="flex gap-2">
        <label className="w-16">
          <span className="text-xs text-muted-foreground">Icon</span>
          <input value={form.icon} onChange={(e) => set({ icon: e.target.value })} className="field mt-1 w-full px-2 py-1.5 text-center" />
        </label>
        <label className="flex-1">
          <span className="text-xs text-muted-foreground">Its name in the channel list</span>
          <input value={form.label} onChange={(e) => set({ label: e.target.value })} className="field mt-1 w-full px-3 py-1.5" />
        </label>
      </div>

      <div className="space-y-2">
        <span className="text-xs text-muted-foreground">When it runs (at most {MAX_TIMES} times a day, an hour apart)</span>
        {form.slots.map((s, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            {s.date && <span className="text-xs">Monthly, on the {ordinal(s.date)}</span>}
            {!s.date && DAYS.map((d: Day) => (
              <button
                key={d}
                type="button"
                onClick={() => setSlot(i, { days: s.days.includes(d) ? s.days.filter((x) => x !== d) : [...s.days, d] })}
                className={cn('h-7 w-10 rounded-md border text-xs', s.days.includes(d) ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground')}
              >
                {d}
              </button>
            ))}
            <TimeField value={s.time} onChange={(time) => setSlot(i, { time })} label="Time" className="h-7 w-24" />
            {form.slots.length > 1 && (
              <Button size="icon" variant="ghost" className="size-7" aria-label="Remove this time" onClick={() => set({ slots: form.slots.filter((_, j) => j !== i) })}>
                <X className="size-4" />
              </Button>
            )}
          </div>
        ))}
        {form.slots.length < MAX_TIMES && (
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => set({ slots: [...form.slots, { days: [...DAYS], time: '18:00' }] })}>
            <Plus className="size-4" /> Another time
          </Button>
        )}
        <JobZone value={form.timezone} onChange={(timezone) => set({ timezone })} disabled={busy} />
        <p className="text-xs text-muted-foreground">{words}</p>
      </div>

      {form.custom && (
        <label className="block">
          <span className="text-xs text-muted-foreground">What it does every run (its prompt): what to look at, what to write, how long</span>
          <textarea
            value={form.custom.prompt}
            onChange={(e) => set({ custom: { ...form.custom!, prompt: e.target.value } })}
            rows={6}
            maxLength={8000}
            placeholder="Read my notes in Projects. Pick one project that looks stalled and suggest one concrete next step, in under 100 words."
            className="field mt-1 w-full px-3 py-2"
          />
        </label>
      )}

      <label className="block">
        <span className="text-xs text-muted-foreground">
          Its standing instructions: what it’s about and how you want it. Change them later by answering in one of its threads.
        </span>
        <textarea
          value={form.instructions}
          onChange={(e) => set({ instructions: e.target.value })}
          rows={4}
          placeholder="Topic, place, language, length, what to stress or skip."
          className="field mt-1 w-full px-3 py-2"
        />
      </label>

      <div className="space-y-1 rounded-lg border p-3">
        <div className="text-xs font-medium text-muted-foreground">What it may do (its rules; it can’t change them)</div>
        {form.custom ? (
          <>
            <OwnRules rules={{ ...form.custom.rules, web: form.web }} onChange={(r) => setForm({ ...form, web: r.web, custom: { ...form.custom!, rules: r } })} />
            {(form.web || !!form.custom.rules.connectors?.length) && (form.custom.rules.calendar || [...form.custom.rules.read, ...form.custom.rules.write].some((p) => p.startsWith('notes'))) && (
              <p className="text-destructive">⚠️ Has {form.web ? 'the web' : 'a connector'} together with your notes or calendar: {form.web ? 'a web page' : 'text from there'} could trick it into sending them out</p>
            )}
          </>
        ) : (
          <ul className="space-y-0.5">
            {plain.map((a) => (
              <li key={a.text} className={cn(a.wide && 'text-destructive')}>
                {a.wide ? '⚠️ ' : '· '}
                {a.text}
              </li>
            ))}
          </ul>
        )}
        {form.template?.web && (
          <label className="flex items-center gap-2 pt-1 text-xs">
            <input type="checkbox" checked={form.web} onChange={(e) => set({ web: e.target.checked })} />
            May use the web (off: it works from what it has, and a page can’t steer it)
          </label>
        )}
        <p className="text-xs text-muted-foreground">
          {postWords(form.template?.post)} Anything else is refused.{' '}
          <Link to="/help" hash="jobs" className="underline">
            How jobs are kept to their rules
          </Link>
        </p>
      </div>

      {needs ? (
        <div className="space-y-2 rounded-lg border border-warning/60 bg-warning/5 p-3">
          <p className="font-medium">This job needs more than {needs.agent} allows</p>
          <ul className="space-y-0.5">
            {needs.beyond.map((b) => (
              <li key={b}>⚠️ {b}</li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Allowing it widens {needs.agent}’s limits: every job of {needs.agent} could then do this too. Or pick another agent for it on the Agents page.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void create(true)} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Allow it for {needs.agent} and create
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setNeeds(null)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button onClick={() => void create()} disabled={busy || !entries.length || !form.label.trim()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Create
        </Button>
      )}
      {error && <p className="text-destructive">{error}</p>}
    </section>
  )
}

/** A job of my own's rules: its own folder always; the web, notes folders to read and write (by
 *  name), and commands. What its agent doesn't allow is asked at Create. */
function OwnRules({ rules, onChange }: { rules: Limits; onChange: (r: Limits) => void }) {
  const notes = (places: string[]) =>
    places
      .filter((p) => p.startsWith('notes'))
      .map((p) => (p === 'notes' ? '*' : p.slice(6)))
      .join(', ')
  const [read, setRead] = useState(notes(rules.read))
  const [write, setWrite] = useState(notes(rules.write))
  const [commands, setCommands] = useState(rules.commands.join(', '))
  const places = (base: string, text: string) => [
    base,
    ...text
      .split(',')
      .map((f) => f.trim().replace(/^\/+|\/+$/g, ''))
      .filter((f) => f && !f.split('/').some((x) => x === '..' || x === '.'))
      .map((f) => (f === '*' ? 'notes' : `notes:${f}`)),
  ]
  const update = (p: { web?: boolean; calendar?: boolean; connectors?: string[]; read?: string; write?: string; commands?: string }) =>
    onChange({
      ...rules,
      web: p.web ?? rules.web,
      calendar: p.calendar ?? rules.calendar,
      connectors: p.connectors ?? rules.connectors,
      read: places('job', p.read ?? read),
      write: places('job:data', p.write ?? write),
      commands: (p.commands ?? commands)
        .split(',')
        .map((x) => x.trim().replace(/\s+/g, ' '))
        .filter(Boolean),
    })
  const field = 'field mt-1 w-full px-2 py-1'
  return (
    <div className="space-y-2 pt-1">
      <p className="text-xs text-muted-foreground">It always reads its own folder and keeps its results there; its result is posted in its channel, and it can keep notes in
        that channel’s folder.</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={rules.web} onChange={(e) => update({ web: e.target.checked })} />
        Search and read the web
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={rules.calendar === true} onChange={(e) => update({ calendar: e.target.checked })} />
        See today’s events on your calendar
      </label>
      <ConnectorChoice chosen={rules.connectors ?? []} onChange={(connectors) => update({ connectors })} />
      <label className="block">
        <span className="text-xs text-muted-foreground">Notes folders it reads (by name, e.g. Projects, Topics; * for all of them; none: no notes)</span>
        <input value={read} onChange={(e) => (setRead(e.target.value), update({ read: e.target.value }))} placeholder="None" className={field} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">Notes folders it writes (* for all)</span>
        <input value={write} onChange={(e) => (setWrite(e.target.value), update({ write: e.target.value }))} placeholder="None" className={field} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">Commands it runs (from its agent’s, e.g. video-search)</span>
        <input value={commands} onChange={(e) => (setCommands(e.target.value), update({ commands: e.target.value }))} placeholder="None" className={field} />
      </label>
    </div>
  )
}

/** A job just made: run it now (autoStart: it starts by itself, as an idea from the gallery does). */
function Made({ name, label, autoStart = false }: { name: string; label: string; autoStart?: boolean }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => {
    getAiStatus().then(
      (s) => setSignedIn(s.loggedIn),
      () => setSignedIn(false),
    )
  }, [])
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-medium">
        <Check className="size-4 text-success" /> Made {label}
      </h2>
      <p className="text-muted-foreground">
        It runs at its times and posts in its channel.{' '}
        {autoStart ? 'Its first run starts now, so you see a post without waiting.' : 'Run it now to see the first one without waiting.'}
      </p>
      {signedIn !== null && (
        <RunWatch
          job={name}
          canRun={signedIn}
          autoStart={autoStart}
          notReady={<>Not signed in: <Link to="/settings/{-$section}" params={{ section: 'ai' }} className="text-primary underline">Settings → AI</Link>, then run it here or with /run.</>}
        />
      )}
      <div className="flex gap-3">
        <Link {...channelLink(name)} className="text-primary underline">
          Open its channel
        </Link>
        <Link to="/new-job" reloadDocument className="text-primary underline">
          Make another
        </Link>
      </div>
    </section>
  )
}
