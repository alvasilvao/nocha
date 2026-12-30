// A model to run on: the ones of the AI in use (Settings → AI), or the default (none: null). A model of
// your own server can be chosen whatever is in use, and stays.
import { useEffect, useState } from 'react'
import { SearchSelect } from '#/components/ui/search-select'
import { Select } from '#/components/ui/select'
import type { SelectOption } from '#/components/ui/select'
import { getAi } from '#/functions/claude-login'
import type { Ai, PiStatus } from '#/functions/claude-login'
import { CLAUDE_MODELS, bestFirst } from '#/lib/claude-models'
import { modelName as claudeName } from '#/lib/usage'
import { cn } from '#/lib/utils'

/** The providers paid per use: their models say their price. */
export const PAID_PER_USE = ['openai', 'openrouter']

/** A model as it's said (Opus 5.6, GPT-6.2 Sol); its id, without the provider, where its name isn't known. */
export function modelName(m: string, pi?: PiStatus) {
  const slash = m.indexOf('/')
  const name = slash > 0 ? pi?.names?.[m.slice(0, slash)]?.[m.slice(slash + 1)] : undefined
  return name ?? claudeName(m.split('/').pop()!)
}

/** A dropdown, with a box to search in when there are many. */
export const ModelPicker = (p: React.ComponentProps<typeof Select>) => (p.options.length > 20 ? <SearchSelect {...p} /> : <Select {...p} />)

/** A provider's models as choices. */
export function modelOptions(provider: string, pi: PiStatus): SelectOption[] {
  const ids = pi.models[provider] ?? []
  if (provider === 'claude') return (ids.length ? bestFirst(ids, pi.prices?.claude) : CLAUDE_MODELS).map((m) => ({ value: m, label: modelName(m) }))
  return (provider === 'openai-codex' ? bestFirst(ids, pi.prices?.[provider]) : ids).map((m) => {
    const p = PAID_PER_USE.includes(provider) ? pi.prices?.[provider]?.[m] : undefined
    return { value: `${provider}/${m}`, label: modelName(`${provider}/${m}`, pi), hint: p && `$${p[0]} · $${p[1]}` }
  })
}

type Props = {
  /** What getAi said, where it's known already: the list is whole from the start. */
  ai?: Ai
  value: string
  onChange: (m: string) => void
  className?: string
  none?: string | null
  /** All that were chosen, for other providers too: said when none of them counts now. */
  chosen?: string[]
}

/** The models to choose from; null while no AI is chosen: only the default to offer. */
function offeredBy({ choice, pi }: Ai, none: string | null): SelectOption[] | null {
  if (!choice) return null
  const provider = choice.engine === 'pi' ? choice.model.split('/')[0]! : 'claude'
  const own = none !== null && provider !== 'local' ? modelOptions('local', pi).map((o) => ({ ...o, hint: 'your server' })) : []
  return [...modelOptions(provider, pi), ...own]
}

export function ModelSelect({ ai, value, onChange, className, none = 'The default', chosen = [] }: Props) {
  const [asked, setAsked] = useState<Ai | null>(null)
  const known = !!ai
  useEffect(() => {
    if (!known) void getAi().then(setAsked, () => {}) // not known: the default, and the one it has
  }, [known])
  const now = ai ?? asked
  const offered = now && offeredBy(now, none)
  const listed = offered?.some((o) => o.value === value)
  const options = [
    ...(none !== null ? [{ value: '', label: none }] : []),
    ...(offered ?? []),
    ...(value && !listed ? [{ value, label: CLAUDE_MODELS.includes(value) ? `${value} (always the latest)` : offered ? `${modelName(value, now?.pi)} (no longer offered)` : modelName(value, now?.pi) }] : []),
  ]
  const other = !value && chosen.at(-1)
  return (
    <>
      <ModelPicker label="Model" value={value} onChange={onChange} options={options} className={cn('h-auto w-full justify-between border bg-background py-1.5 font-normal', className)} />
      {other && <span className="mt-1 block text-xs text-muted-foreground">{modelName(other, now?.pi)} was chosen for another AI, so it isn’t used now.</span>}
    </>
  )
}
