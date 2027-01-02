// What can be changed in a job: its name, model and instructions (JobForm), its times (TimesForm).
import { Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ModelSelect } from '#/components/ModelSelect'
import { useChange } from '#/components/agents/use-change'
import { Button } from '#/components/ui/button'
import { SearchSelect } from '#/components/ui/search-select'
import { changeJob, setJobSchedule } from '#/functions/agents'
import type { AgentJob } from '#/functions/agents'
import { getTimerDetail } from '#/functions/schedule'
import { errorText } from '#/lib/errors'
import { MAX_TIMES, entryWords, timesWords } from '#/lib/schedule-words'
import { zoneOptions } from '#/lib/time-zones'
import { cn } from '#/lib/utils'

/** A job's name, icon, model, standing instructions and, when it's its own, its prompt. What it may do isn't
 *  changed here. */
export function JobForm({ j, onDone }: { j: AgentJob; onDone: () => void }) {
  const [label, setLabel] = useState(j.label)
  const [icon, setIcon] = useState(j.icon)
  const [instructions, setInstructions] = useState(j.instructions)
  const [model, setModel] = useState(j.model)
  // Its own prompt.md, loaded with the form; null until then.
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
    const fields = { label, icon, instructions, ...(model === j.model ? {} : { model }), ...(prompt === null ? {} : { prompt }) }
    if (await change(() => changeJob({ data: { job: j.name, fields } }), `Saved ${label.trim()}`)) onDone()
  }
  const input = 'field mt-1 w-full px-3 py-1.5'
  return (
    <div className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="flex gap-2">
        <label className="w-16">
          <span className="text-xs text-muted-foreground">Icon</span>
          <input value={icon} onChange={(e) => setIcon(e.target.value)} className={cn(input, 'px-2 text-center')} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-muted-foreground">Name{j.template === 'study' && ' (its topic note and lessons are renamed with it)'}</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} className={input} />
        </label>
      </div>
      <label className="block">
        <span className="text-xs text-muted-foreground">Your instructions: what to stress or skip, how long, in what style. Read in every run.</span>
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={5} className={cn(input, 'py-2')} />
      </label>
      <label className="block">
        <span className="text-xs text-muted-foreground">Model</span>
        {j.pinned ? (
          <span className="block">{j.model || 'The default'}, set in its job.toml</span>
        ) : (
          <ModelSelect value={model} onChange={setModel} none="Its agent’s, or the default" chosen={j.models} className="mt-1 px-3" />
        )}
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
export function TimesForm({ j, onDone }: { j: AgentJob; onDone: () => void }) {
  const [times, setTimes] = useState<string[]>(j.schedule.length ? j.schedule : ['07:00'])
  const own = j.timezone ?? ''
  const [timezone, setTimezone] = useState(own)
  const zones = useMemo(() => [{ value: '', label: 'Yours, wherever you are' }, ...zoneOptions(own)], [own])
  const { busy, change } = useChange()
  const save = async () => {
    const kept = times.filter((t) => t.trim())
    const data = { job: j.name, times, ...(timezone === own ? {} : { timezone }) }
    const ok = await change(() => setJobSchedule({ data }), `${j.label}: ${kept.length ? timesWords(kept, timezone) : 'off'}`)
    if (ok) onDone()
  }
  return (
    <div className="space-y-2 rounded-lg bg-muted p-2 text-xs">
      <p className="text-muted-foreground">
        A time a day (<code>07:30</code>), on some days (<code>Mon..Fri 06:00</code>, <code>Sat,Sun 09:00</code>), on a day of the month (<code>1st 08:00</code>). At most {MAX_TIMES}, an hour apart. None: off.
      </p>
      {times.map((t, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={t}
            onChange={(e) => setTimes(times.map((x, k) => (k === i ? e.target.value : x)))}
            className="field w-44 px-2 py-1 font-mono"
            aria-label={`Time ${i + 1}`}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Remove this time" onClick={() => setTimes(times.filter((_, k) => k !== i))}>
            <X />
          </Button>
          {t.trim() && <span className="text-muted-foreground">{entryWords(t.trim())}</span>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-2">
        <span>Time zone</span>
        <SearchSelect label="Time zone" className="h-7 border bg-card text-xs" value={timezone} disabled={busy} onChange={setTimezone} options={zones} />
        {timezone && <span className="text-muted-foreground">Its times and dates stay there when you move.</span>}
      </div>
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
