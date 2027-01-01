// Settings → AI, after a change of AI: the agents and jobs whose own model isn't one of its, each with a
// model suggested instead. Legacy choices wait for approval.
import { useEffect, useState } from 'react'
import { ModelPicker, PAID_PER_USE, modelName, modelOptions } from '#/components/ModelSelect'
import { Button } from '#/components/ui/button'
import { getModelReview, saveModels, suggestModels } from '#/functions/ai-login'
import type { ModelRow, PiStatus } from '#/functions/ai-login'

const NONE = 'none'

/** inUse: the provider in use; the review is asked again when it changes. */
export function ModelReview({ inUse, name, pi, onSaved }: { inUse: string; name: string; pi: PiStatus; onSaved: () => void }) {
  const [rows, setRows] = useState<ModelRow[]>([])
  const [suggested, setSuggested] = useState<Record<string, string> | null>(null)
  const [mine, setMine] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let left = false
    setRows([])
    setSuggested(null)
    setMine({})
    void (async () => {
      const found = await getModelReview().catch(() => [])
      if (left || !found?.length) return
      setRows(found)
      const s = await suggestModels().catch(() => ({}))
      if (!left) setSuggested(s)
    })()
    return () => {
      left = true
    }
  }, [inUse])

  if (!rows.length) return null
  const picked = (r: ModelRow) => mine[r.key] ?? suggested?.[r.key] ?? (r.default ? '' : NONE)
  const save = async (picks: { key: string; model: string }[]) => {
    setBusy(true)
    setError('')
    try {
      setRows(await saveModels({ data: picks }))
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const blocked = rows.some((r) => r.why === 'blocked')
  const switched = rows.some((r) => r.why === 'switched')
  const ready = rows.map((r) => ({ key: r.key, model: picked(r) })).filter((p) => p.model !== NONE)
  const toDefault = rows.filter((r) => r.default)
  return (
    <section aria-label="Models to choose again" className="space-y-3 rounded-xl border bg-card p-3 text-sm">
      <div className="space-y-1">
        <h3 className="font-medium">{rows.length === 1 ? 'A model to choose again' : `${rows.length} models to choose again`}</h3>
        <p className="text-xs text-muted-foreground">
          {blocked ? "Claude Code is no longer available. Choose a replacement for each affected job or agent before it can run." : switched ? `These were chosen for another AI. Until you choose, they run on ${name}’s default model.` : 'These are no longer offered, so what runs on them may fail.'}
          {PAID_PER_USE.includes(inUse) && ` ${name} is paid per use: every run costs money. Prices are for a million tokens, in and out.`}
        </p>
      </div>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-40 flex-1">
              <span className="block">
                {r.icon} {r.label}
              </span>
              <span className="block text-xs text-muted-foreground">
                {r.kind === 'agent' ? 'Agent · ' : r.kind === 'job' ? 'Job · ' : ''}
                {modelName(r.was, pi)}
                {r.why === 'gone' && ', no longer offered'}
              </span>
            </span>
            <ModelPicker
              label={`Model for ${r.label}`}
              value={picked(r)}
              onChange={(m) => setMine((now) => ({ ...now, [r.key]: m }))}
              options={[r.default ? { value: '', label: 'The default' } : { value: NONE, label: 'Pick a model' }, ...modelOptions(r.provider, pi)]}
              className="w-56 justify-between border bg-background font-normal"
            />
          </li>
        ))}
      </ul>
      {!suggested && <p className="text-xs text-muted-foreground">Finding the closest models…</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !suggested || !ready.length} onClick={() => void save(ready)}>
          Use these
        </Button>
        {toDefault.length > 0 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(toDefault.map((r) => ({ key: r.key, model: '' })))}>
            {toDefault.length === 1 ? 'Use the default' : 'Use the default for all'}
          </Button>
        )}
      </div>
    </section>
  )
}
