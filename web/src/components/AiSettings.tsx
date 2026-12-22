// Settings → AI: what runs jobs and answers. You pick whose subscription or API key to use and sign in;
// the program that runs it (Claude Code for Claude, pi for the rest) follows from that and is only named.
import { useEffect, useState } from 'react'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { ModelSelect } from '#/components/ModelSelect'
import { Button } from '#/components/ui/button'
import { getAi, setAi } from '#/functions/claude-login'
import type { Engine, PiStatus } from '#/functions/claude-login'

// 'claude' is Claude's own sign-in; the others are pi's provider ids.
const SUBSCRIPTIONS: Record<string, string> = {
  claude: 'Claude',
  'openai-codex': 'ChatGPT',
  'github-copilot': 'GitHub Copilot',
  'kimi-coding': 'Kimi Code',
  xai: 'SuperGrok / X Premium',
  'opencode-go': 'OpenCode Go',
  zai: 'Z.AI Coding Plan',
}
const API_KEYS: Record<string, string> = {
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
}
const NAMES = { ...SUBSCRIPTIONS, ...API_KEYS }
const field = 'w-full rounded-md border bg-background px-3 py-1.5 text-sm'
const providerOf = (c: Engine) => (c.engine === 'pi' ? c.model.split('/')[0]! : 'claude')

export function AiSettings({ onChanged }: { onChanged: () => void }) {
  const [saved, setSaved] = useState<Engine | null>(null)
  const [pi, setPi] = useState<PiStatus>({ loggedIn: [], models: {} })
  const [provider, setProvider] = useState('claude')
  const [error, setError] = useState('')

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  useEffect(() => {
    getAi().then(({ choice, pi }) => {
      setSaved(choice)
      setPi(pi)
      setProvider(providerOf(choice))
    }, fail)
  }, [])

  const save = async (c: Engine) => {
    setError('')
    try {
      setSaved(await setAi({ data: c }))
      onChanged()
    } catch (e) {
      fail(e)
    }
  }

  if (!saved) return <p className="text-sm text-muted-foreground">{error || 'Loading…'}</p>
  const inUse = providerOf(saved)
  const models = (pi.models[provider] ?? []).map((m) => `${provider}/${m}`)
  const choose = (list = models) => save(provider === 'claude' ? { engine: 'claude', model: '' } : { engine: 'pi', model: list[0]! })
  const signedIn = pi.loggedIn.includes(provider)

  // A sign-in just done puts that AI to use; one found already there waits for the button.
  const onSignedIn = async (fresh: boolean) => {
    if (provider === 'claude') {
      if (fresh && inUse !== 'claude') await choose()
      else onChanged()
      return
    }
    try {
      const now = (await getAi()).pi
      setPi(now)
      const list = (now.models[provider] ?? []).map((m) => `${provider}/${m}`)
      if (fresh && inUse !== provider && list.length) await choose(list)
    } catch (e) {
      fail(e)
    }
  }

  const buttons = (title: string, names: Record<string, string>) => (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{title}</p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(names).map(([id, name]) => (
          <Button key={id} size="sm" variant={provider === id ? 'default' : 'outline'} aria-pressed={provider === id} onClick={() => setProvider(id)}>
            {name}
            {inUse === id && <span className="text-xs opacity-70">· in use</span>}
          </Button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="space-y-4">
      {buttons('Your subscription', SUBSCRIPTIONS)}
      {buttons('Or an API key (pay per use)', API_KEYS)}

      <div className="space-y-3 rounded-md border p-3">
        <ClaudeSignIn
          key={`${provider}-${signedIn}`}
          provider={provider === 'claude' ? null : provider}
          name={NAMES[provider] ?? provider}
          apiKey={provider in API_KEYS}
          signedIn={signedIn}
          onSignedIn={(_, fresh) => void onSignedIn(fresh)}
        />
        {inUse !== provider ? (
          (provider === 'claude' || signedIn) && (
            <Button size="sm" variant="outline" disabled={provider !== 'claude' && !models.length} onClick={() => void choose()}>
              Use {NAMES[provider] ?? provider}
            </Button>
          )
        ) : (
          <label className="block space-y-1 text-sm">
            <span>Default model</span>
            <ModelSelect value={saved.model} none={provider === 'claude' ? 'Claude’s own' : null} className={field} onChange={(model) => void save({ engine: saved.engine, model })} />
          </label>
        )}
        <p className="text-xs text-muted-foreground">Nocha runs {NAMES[provider] ?? provider} with {provider === 'claude' ? 'Claude Code' : 'pi'}.</p>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
