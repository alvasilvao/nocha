// An agent's fields, filled in by hand: a new one's, or one being edited.
import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useState } from 'react'
import { ModelSelect } from '#/components/ModelSelect'
import { useChange } from '#/components/agents/use-change'
import { Button } from '#/components/ui/button'
import { changeAgent, createAgent } from '#/functions/agents'
import type { AgentCard } from '#/functions/agents'
import { toast } from 'sonner'
import { agentNameOf } from '#/lib/dm'
import { cn } from '#/lib/utils'

const SOUL_HINT = `Who I am: a patient tutor who teaches in small steps.
How I talk: plain words, short, no emoji.
What I care about: that you try first; sources for every claim.
Who you are, to me: you learn best from examples.`

/** New agent (no `agent`), or an agent's name, icon, what it's for, soul and model. What it can reach isn't asked: every
 *  agent reaches the same (lib/access.py). */
export function AgentForm({ agent, onDone }: { agent?: AgentCard; onDone: () => void }) {
  const [label, setLabel] = useState(agent?.label ?? '')
  const [icon, setIcon] = useState(agent?.icon ?? '🤖')
  const [about, setAbout] = useState(agent?.about ?? '')
  const [soul, setSoul] = useState(agent?.soul ?? '')
  const [model, setModel] = useState(agent?.model ?? '')
  const { busy, change } = useChange()
  const save = async () => {
    const fields = { label, icon, about, soul, ...(model === (agent?.model ?? '') ? {} : { model }) }
    const done = await change(async () => {
      if (agent) return changeAgent({ data: { id: agent.id, fields } })
      const made = await createAgent({ data: fields })
      toast('Created @' + made.id)
    })
    if (done) onDone()
  }
  const input = 'field mt-1 w-full px-3 py-1.5'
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
          Who it is: its soul, read first in every run of its jobs. Words it follows.
        </span>
        <textarea value={soul} onChange={(e) => setSoul(e.target.value)} rows={5} maxLength={6000} placeholder={SOUL_HINT} className={cn(input, 'py-2')} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">Model, for its jobs and your messages with it</span>
        <ModelSelect value={model} onChange={setModel} chosen={agent?.models} className="mt-1 px-3" />
      </label>
      <p className="text-xs text-muted-foreground">
        It can read and write all your notes, and use the web and your connectors, as every agent can. <Link to="/permissions" className="underline">What agents can reach</Link>
      </p>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy || !label.trim()}>
          {agent ? 'Save' : 'Make it'}
        </Button>
      </div>
    </div>
  )
}
