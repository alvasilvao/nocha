// A model to run on: the ones of the AI in use (Settings → AI), or the default (none: null). A choice made
// for another AI is kept and shown as not used.
import { useEffect, useState } from 'react'
import { getAi } from '#/functions/claude-login'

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
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      {none !== null && <option value="">{none}</option>}
      {ai?.map((m) => (
        <option key={m} value={m}>
          {m.split('/').pop()}
        </option>
      ))}
      {value && (!ai || unused) && <option value={value}>{ai ? `${value} (not offered by the AI in use)` : value}</option>}
    </select>
  )
}
