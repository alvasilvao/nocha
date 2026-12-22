// A model to run on: the ones of the AI in use (Settings → AI), or the default. A choice made for the
// other AI is kept and shown as not used.
import { useEffect, useState } from 'react'
import { getAi } from '#/functions/claude-login'

const CLAUDE_MODELS = ['fable', 'opus', 'sonnet', 'haiku']

export function ModelSelect({ value, onChange, className, none = 'The default' }: { value: string; onChange: (m: string) => void; className?: string; none?: string }) {
  const [ai, setAi] = useState<{ name: string; models: string[] } | null>(null)
  useEffect(() => {
    void getAi().then(({ choice, pi }) => {
      if (choice.engine !== 'pi') return setAi({ name: 'Claude', models: CLAUDE_MODELS })
      const provider = choice.model.split('/')[0]!
      setAi({ name: 'pi', models: (pi.models[provider] ?? []).map((m) => `${provider}/${m}`) })
    })
  }, [])
  const unused = value && ai && !ai.models.includes(value)
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">{none}</option>
      {ai?.models.map((m) => (
        <option key={m} value={m}>
          {m.split('/').pop()}
        </option>
      ))}
      {value && (!ai || unused) && <option value={value}>{ai ? `${value} (not offered by ${ai.name})` : value}</option>}
    </select>
  )
}
