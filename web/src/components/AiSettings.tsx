// Settings → AI: what runs jobs and answers, Claude Code or pi, and signing in to it.
import { useEffect, useState } from 'react'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { ModelSelect } from '#/components/ModelSelect'
import { Button } from '#/components/ui/button'
import { getAi, setAi } from '#/functions/claude-login'
import type { Engine, PiStatus } from '#/functions/claude-login'

const PROVIDERS: Record<string, string> = {
  'openai-codex': 'ChatGPT subscription',
  'github-copilot': 'GitHub Copilot',
  'kimi-coding': 'Kimi Code',
  xai: 'SuperGrok or X Premium',
  'opencode-go': 'OpenCode Go',
  zai: 'Z.AI GLM Coding Plan',
  openai: 'OpenAI API key',
  openrouter: 'OpenRouter API key (pay per use)',
}
const field = 'w-full rounded-md border bg-background px-3 py-1.5 text-sm'

export function AiSettings({ onChanged }: { onChanged: () => void }) {
  const [saved, setSaved] = useState<Engine | null>(null)
  const [pi, setPi] = useState<PiStatus>({ loggedIn: [], models: {} })
  const [engine, setEngine] = useState<Engine['engine']>('claude')
  const [provider, setProvider] = useState('openai-codex')
  const [model, setModel] = useState('')
  const [error, setError] = useState('')

  const load = () =>
    getAi().then(
      ({ choice, pi }) => {
        setSaved(choice)
        setPi(pi)
        if (choice.engine === 'pi') {
          const [p = 'openai-codex', ...rest] = choice.model.split('/')
          setEngine('pi')
          setProvider(p)
          setModel(rest.join('/'))
        }
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    )
  useEffect(() => void load(), [])

  const save = async (c: Engine) => {
    setError('')
    try {
      setSaved(await setAi({ data: c }))
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (!saved) return <p className="text-sm text-muted-foreground">{error || 'Loading…'}</p>
  const models = pi.models[provider] ?? []
  const chosen = models.includes(model) ? model : (models[0] ?? '')
  const signedIn = pi.loggedIn.includes(provider)
  const unsaved = engine === 'pi' && (saved.engine !== 'pi' || saved.model !== `${provider}/${chosen}`)

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['claude', 'pi'] as const).map((e) => (
          <Button
            key={e}
            size="sm"
            variant={engine === e ? 'default' : 'outline'}
            onClick={() => {
              setEngine(e)
              if (e === 'claude' && saved.engine !== 'claude') void save({ engine: 'claude', model: '' })
            }}
          >
            {e === 'claude' ? 'Claude Code' : 'pi'}
          </Button>
        ))}
      </div>
      {engine === 'claude' ? (
        <div className="space-y-3">
          <ClaudeSignIn onSignedIn={onChanged} />
          {saved.engine === 'claude' && (
            <label className="block space-y-1 text-sm">
              <span>Default model</span>
              <ModelSelect value={saved.model} none="Claude Code’s own" className={field} onChange={(m) => void save({ engine: 'claude', model: m })} />
            </label>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span>Sign in with</span>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className={field}>
              {Object.entries(PROVIDERS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <ClaudeSignIn key={`${provider}-${signedIn}`} provider={provider} signedIn={signedIn} onSignedIn={() => void load()} />
          <label className="block space-y-1 text-sm">
            <span>Model</span>
            <select value={chosen} onChange={(e) => setModel(e.target.value)} className={field}>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <Button size="sm" disabled={!unsaved || !chosen} onClick={() => void save({ engine: 'pi', model: `${provider}/${chosen}` })}>
            {unsaved ? 'Use pi with this model' : 'In use'}
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
