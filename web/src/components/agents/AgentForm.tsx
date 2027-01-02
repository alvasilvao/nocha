// An agent's fields, filled in by hand: a new one's, or one being edited.
import { X } from 'lucide-react'
import { useState } from 'react'
import { askConfirm } from '#/components/Ask'
import { ConnectorChoice } from '#/components/ConnectorSettings'
import { ModelSelect } from '#/components/ModelSelect'
import { useChange } from '#/components/agents/use-change'
import { Button } from '#/components/ui/button'
import { changeAgent, createAgent, limitsAdded } from '#/functions/agents'
import type { AgentCard, Limits } from '#/functions/agents'
import { toast } from 'sonner'
import { agentNameOf } from '#/lib/dm'
import { cn } from '#/lib/utils'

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
const DM_KEEPS = ['notes', 'web', 'both'] as const
type DmKeeps = (typeof DM_KEEPS)[number]
const DM_WORDS: Record<DmKeeps, string> = {
  notes: 'All your notes, without the web',
  web: 'The web, with only the folders named above',
  both: '⚠️ Both: a web page could trick it into sending your notes out',
}

export function AgentForm({ agent, onDone }: { agent?: AgentCard; onDone: () => void }) {
  const [label, setLabel] = useState(agent?.label ?? '')
  const [icon, setIcon] = useState(agent?.icon ?? '🤖')
  const [about, setAbout] = useState(agent?.about ?? '')
  const [soul, setSoul] = useState(agent?.soul ?? '')
  const [model, setModel] = useState(agent?.model ?? '')
  const base = agent?.limits ?? NO_LIMITS
  const [lim, setLim] = useState(base)
  const [dm, setDm] = useState<DmKeeps>(agent?.dm?.choice && agent.dm.web ? (agent.dm.all_notes ? 'both' : 'web') : 'notes')
  const [read, setRead] = useState(notesOf(base.read))
  const [write, setWrite] = useState(notesOf(base.write))
  const [commands, setCommands] = useState(base.commands.join(', '))
  const { busy, change } = useChange()
  const limits = (): Limits => ({
    ...lim,
    read: placesOf(lim.read.length ? lim.read : JOB_ONLY, read),
    write: placesOf(lim.write.length ? lim.write : JOB_ONLY, write),
    commands: commands
      .split(',')
      .map((c) => c.trim().replace(/\s+/g, ' '))
      .filter(Boolean),
  })
  // The web and all the notes: its DM keeps one of them, or both if I say so (lib/access.py); the default agent's has both.
  const dmChoice = !agent?.default && lim.web && (read.all || write.all)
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
    const fields = { label, icon, about, soul, ...(model === (agent?.model ?? '') ? {} : { model }), limits: l, ...(dmChoice ? { dm } : {}) }
    const done = await change(async () => {
      if (agent) return changeAgent({ data: { id: agent.id, fields } })
      const made = await createAgent({ data: fields })
      toast('Created @' + made.id)
    })
    if (done) onDone()
  }
  const input = 'field mt-1 w-full px-3 py-1.5'
  const check = 'flex items-start gap-2'
  const notesField = (what: string, n: NotesAccess, set: (n: NotesAccess) => void) => (
    <div>
      <span className="text-xs text-muted-foreground">Notes its jobs may {what}</span>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
        <label className={check}>
          <input type="checkbox" checked={n.all} onChange={(e) => set({ ...n, all: e.target.checked })} className="mt-1" />
          <span>All my notes {n.all && <span className="text-warning-text">⚠️</span>}</span>
        </label>
        {!n.all && (
          <input
            value={n.folders}
            onChange={(e) => set({ ...n, folders: e.target.value })}
            placeholder="Folders, e.g. Study, Topics (none: no notes)"
            className="field min-w-48 flex-1 px-2 py-1"
          />
        )}
      </div>
    </div>
  )
  return (
    <div
      className={cn('space-y-3 p-3 text-sm', !agent && 'rounded-xl border bg-card')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing || busy) return
        e.preventDefault()
        onDone()
      }}
    >
      {/* Stays in sight: the form is longer than a phone's screen. */}
      <div className="sticky top-(--pane-header) z-10 -mx-3 -mt-3 flex items-center justify-between rounded-t-xl border-b bg-card py-1.5 pr-1.5 pl-3">
        <h2 className="font-medium">{agent ? `Edit ${agent.label}` : 'New agent'}</h2>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy}>
          <X /> Cancel
        </Button>
      </div>
      <div className="flex gap-2">
        <label className="w-16">
          <span className="text-xs text-muted-foreground">Icon</span>
          <input value={icon} onChange={(e) => setIcon(e.target.value)} className={cn(input, 'px-2 text-center')} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-muted-foreground">Name</span>
          <input readOnly={agent?.default} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="tutor" className={input} autoFocus={!agent} />
          <span className="text-xs text-muted-foreground">{agent?.default ? 'The default agent is @nocha.' : label.trim() ? '@' + (agentNameOf(label) || 'agent') : 'Lowercase letters, numbers and hyphens.'}</span>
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
        <ModelSelect value={model} onChange={setModel} chosen={agent?.models} className="mt-1 px-3" />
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
        <label className={check}>
          <input type="checkbox" checked={!!lim.calendar} onChange={(e) => setLim({ ...lim, calendar: e.target.checked })} className="mt-1" />
          <span>See today’s calendar events (a job with the web still can’t)</span>
        </label>
        <ConnectorChoice chosen={lim.connectors ?? []} onChange={(connectors) => setLim({ ...lim, connectors })} />
        <label className="block">
          <span className="text-xs text-muted-foreground">Commands its jobs may run (Nocha’s tools or programs, e.g. video-search, cargo)</span>
          <input value={commands} onChange={(e) => setCommands(e.target.value)} placeholder="None" className={input} disabled={lim.shell} />
        </label>
        <label className={check}>
          <input type="checkbox" checked={lim.shell} onChange={(e) => setLim({ ...lim, shell: e.target.checked })} className="mt-1" />
          <span>
            Any command{' '}
            {lim.shell && <span className="text-warning-text">⚠️ a command can read any file this account can, and reach the network</span>}
          </span>
        </label>
        <label className={check}>
          <input type="checkbox" checked={lim.agents} onChange={(e) => setLim({ ...lim, agents: e.target.checked })} className="mt-1" />
          <span>Start helper agents (with the same rules)</span>
        </label>
      </fieldset>
      {dmChoice && (
        <fieldset className="space-y-2 rounded-lg border p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">In direct messages, and when you tag it</legend>
          <p className="text-xs text-muted-foreground">Its limits have the web and all your notes. Which does it get when you talk to it?</p>
          {DM_KEEPS.map((k) => (
            <label key={k} className={check}>
              <input type="radio" name="dm" checked={dm === k} onChange={() => setDm(k)} className="mt-1" />
              <span className={cn(k === 'both' && 'text-warning-text')}>{DM_WORDS[k]}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy || !label.trim()}>
          {agent ? 'Save' : 'Make it'}
        </Button>
      </div>
    </div>
  )
}
