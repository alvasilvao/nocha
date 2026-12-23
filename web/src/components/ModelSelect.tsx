// A model to run on: the ones of the AI in use (Settings → AI), or the default (none: null). A choice made
// for another AI is kept and shown as not used.
import { useEffect, useState } from 'react'
import { Select } from '#/components/ui/select'
import { getAi } from '#/functions/claude-login'
import { cn } from '#/lib/utils'

const CLAUDE_MODELS = ['fable', 'opus', 'sonnet', 'haiku']

export function ModelSelect({ value, onChange, className, none = 'The default' }: { value: string; onChange: (m: string) => void; className?: string; none?: string | null }) {
  const [ai, setAi] = useState<string[] | null>(null)
  useEffect(() => {
    void getAi().then(({ choice, pi }) => {
      if (!choice) return // none chosen yet: only the default to offer
      if (choice.engine !== 'pi') return setAi(CLAUDE_MODELS)
      const provider = choice.model.split('/')[0]!
      setAi((pi.models[provider] ?? []).map((m) => `${provider}/${m}`))
    })
  }, [])
  const unused = value && ai && !ai.includes(value)
  const options = [
    ...(none !== null ? [{ value: '', label: none }] : []),
    ...(ai ?? []).map((m) => ({ value: m, label: m.split('/').pop() })),
    ...(value && (!ai || unused) ? [{ value, label: ai ? `${value} (not offered by the AI in use)` : value }] : []),
  ]
  return <Select label="Model" value={value} onChange={onChange} options={options} className={cn('h-auto w-full justify-between border bg-background py-1.5 font-normal', className)} />
}
