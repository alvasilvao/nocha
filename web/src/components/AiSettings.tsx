// Settings → AI: what runs jobs and answers. You pick whose subscription or API key to use and sign in;
// the program that runs it (Claude Code for Claude, pi for the rest) follows from that and is only named.
import { useEffect, useState } from 'react'
import { Choice, ChoiceList } from '#/components/ChoiceList'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { ModelSelect } from '#/components/ModelSelect'
import { Button } from '#/components/ui/button'
import { getAi, setAi } from '#/functions/claude-login'
import type { Engine, PiStatus } from '#/functions/claude-login'

// 'claude' is Claude's own sign-in; the others are pi's provider ids. Name, then what it takes.
type Names = Record<string, [string, string]>
const SUBSCRIPTIONS: Names = {
  claude: ['Claude', 'A Claude Pro or Max plan'],
  'openai-codex': ['ChatGPT', 'A ChatGPT plan'],
  'github-copilot': ['GitHub Copilot', 'A Copilot plan'],
  'kimi-coding': ['Kimi Code', 'A Kimi plan'],
  xai: ['Grok', 'SuperGrok or X Premium'],
  'opencode-go': ['OpenCode Go', 'The key of your Go plan'],
  zai: ['Z.AI', 'The key of your GLM Coding Plan'],
}
const API_KEYS: Names = {
  openai: ['OpenAI API', 'An OpenAI key'],
  openrouter: ['OpenRouter', 'Many models on one key'],
}
const NAMES = { ...SUBSCRIPTIONS, ...API_KEYS }
const field = 'w-full rounded-md border bg-background px-3 py-1.5 text-sm'
const providerOf = (c: Engine) => (c.engine === 'pi' ? c.model.split('/')[0]! : 'claude')

export function AiSettings({ onChanged }: { onChanged: () => void }) {
  const [saved, setSaved] = useState<Engine | null>(null)
  const [pi, setPi] = useState<PiStatus>({ loggedIn: [], models: {} })
  const [provider, setProvider] = useState('claude')
  const [open, setOpen] = useState(true)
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

  const name = NAMES[provider]?.[0] ?? provider
  const pick = (id: string) => {
    setError('')
    setOpen(id !== provider || !open)
    setProvider(id)
  }
  const panel = (
    <>
      <ClaudeSignIn
        key={`${provider}-${signedIn}`}
        provider={provider === 'claude' ? null : provider}
        name={name}
        apiKey={provider in API_KEYS}
        signedIn={signedIn}
        onSignedIn={(_, fresh) => void onSignedIn(fresh)}
      />
      {inUse !== provider ? (
        (provider === 'claude' || signedIn) && (
          <Button size="sm" variant="outline" disabled={provider !== 'claude' && !models.length} onClick={() => void choose()}>
            Use {name}
          </Button>
        )
      ) : (
        <label className="block space-y-1 text-sm">
          <span>Default model</span>
          <ModelSelect value={saved.model} none={provider === 'claude' ? 'Claude’s own' : null} className={field} onChange={(model) => void save({ engine: saved.engine, model })} />
        </label>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <p className="text-xs text-muted-foreground">Nocha runs {name} with {provider === 'claude' ? 'Claude Code' : 'pi'}.</p>
    </>
  )

  const list = (title: string, names: Names) => (
    <ChoiceList title={title}>
      {Object.entries(names).map(([id, [label, hint]]) => (
        <Choice
          key={id}
          name={label}
          hint={hint}
          inUse={inUse === id}
          status={pi.loggedIn.includes(id) ? 'Signed in' : undefined}
          open={open && provider === id}
          onToggle={() => pick(id)}
        >
          {panel}
        </Choice>
      ))}
    </ChoiceList>
  )

  return (
    <div className="space-y-4">
      {list('Your subscription', SUBSCRIPTIONS)}
      {list('Or an API key, paid per use', API_KEYS)}
    </div>
  )
}
