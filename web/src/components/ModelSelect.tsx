// A model to run on: the ones of the AI in use (Settings → AI), or the default (none: null). A model of
// your own server can be chosen whatever is in use, and stays.
import { useEffect, useState } from 'react'
import { Select } from '#/components/ui/select'
import type { SelectOption } from '#/components/ui/select'
import { getAi } from '#/functions/claude-login'
import type { PiStatus } from '#/functions/claude-login'
import { CLAUDE_MODELS } from '#/lib/claude-models'
import { cn } from '#/lib/utils'

/** The providers paid per use: their models say their price. */
export const PAID_PER_USE = ['openai', 'openrouter']

/** A model's name without its provider. */
export const modelName = (m: string) => m.split('/').pop()!

/** A provider's models as choices. */
export function modelOptions(provider: string, pi: PiStatus): SelectOption[] {
  if (provider === 'claude') return CLAUDE_MODELS.map((m) => ({ value: m, label: m }))
  return (pi.models[provider] ?? []).map((m) => {
    const p = PAID_PER_USE.includes(provider) ? pi.prices?.[provider]?.[m] : undefined
    return { value: `${provider}/${m}`, label: modelName(m), hint: p && `$${p[0]} · $${p[1]}` }
  })
}

type Props = {
  value: string
  onChange: (m: string) => void
  className?: string
  none?: string | null
  /** All that were chosen, for other providers too: said when none of them counts now. */
  chosen?: string[]
}

export function ModelSelect({ value, onChange, className, none = 'The default', chosen = [] }: Props) {
  const [offered, setOffered] = useState<SelectOption[] | null>(null)
  useEffect(() => {
    void getAi().then(({ choice, pi }) => {
      if (!choice) return // none chosen yet: only the default to offer
      const provider = choice.engine === 'pi' ? choice.model.split('/')[0]! : 'claude'
      const own = none !== null && provider !== 'local' ? modelOptions('local', pi).map((o) => ({ ...o, hint: 'your server' })) : []
      setOffered([...modelOptions(provider, pi), ...own])
    }).catch(() => {}) // not known: the default, and the one it has
  }, [none])
  const listed = offered?.some((o) => o.value === value)
  const options = [
    ...(none !== null ? [{ value: '', label: none }] : []),
    ...(offered ?? []),
    ...(value && !listed ? [{ value, label: offered ? `${modelName(value)} (no longer offered)` : modelName(value) }] : []),
  ]
  const other = !value && chosen.at(-1)
  return (
    <>
      <Select label="Model" value={value} onChange={onChange} options={options} className={cn('h-auto w-full justify-between border bg-background py-1.5 font-normal', className)} />
      {other && <span className="mt-1 block text-xs text-muted-foreground">{modelName(other)} was chosen for another AI, so it isn’t used now.</span>}
    </>
  )
}
