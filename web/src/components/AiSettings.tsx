// Settings → AI: what runs jobs and answers. You pick whose subscription or API key to use and sign in;
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Choice, ChoiceList } from '#/components/ChoiceList'
import { ProviderSignIn } from '#/components/ProviderSignIn'
import { LocalServer } from '#/components/LocalServer'
import { ModelReview } from '#/components/ModelReview'
import { ModelSelect } from '#/components/ModelSelect'
import { SearchKey } from '#/components/SearchKey'
import { Button } from '#/components/ui/button'
import { startsOn } from '#/lib/model-order'
import { getAi, setAi } from '#/functions/ai-login'
import type { Ai, ModelChoice } from '#/functions/ai-login'

type Names = Record<string, [string, string]>
const SUBSCRIPTIONS: Names = {
  'openai-codex': ['ChatGPT', 'A ChatGPT plan'],
  'github-copilot': ['GitHub Copilot', 'A Copilot plan'],
  'kimi-coding': ['Kimi Code', 'A Kimi plan'],
  xai: ['Grok', 'SuperGrok or X Premium'],
  'opencode-go': ['OpenCode Go', 'The key of your Go plan'],
  zai: ['Z.AI', 'The key of your GLM Coding Plan'],
}
const API_KEYS: Names = {
  openai: ['OpenAI API', 'An OpenAI key'],
  anthropic: ['Claude API', 'An Anthropic key, not a Claude plan'],
  openrouter: ['OpenRouter', 'Many models on one key'],
}
const OWN: Names = {
  local: ['Local model', 'Ollama, LM Studio, llama.cpp or another server of yours'],
}
/** Those with a web search of their own (lib/pi_run.py's NATIVE_SEARCH). */
const OWN_SEARCH = ['openai', 'openai-codex']
/** The one in use, or null while none is chosen. */
const providerOf = (c: ModelChoice | null) => (!c ? null : c.model.split('/')[0]!)

/** `next`: the way on in Finish setting up, right under the sign-in of the AI in use. */
export function AiSettings({ onChanged, next }: { onChanged: () => void; next?: ReactNode }) {
  const [ai, setAiState] = useState<Ai | null>(null)
  // The row open: the AI in use at first, none on a new install.
  const [provider, setProvider] = useState<string | null>(null)
  const [error, setError] = useState('')

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  useEffect(() => {
    getAi().then((now) => {
      setAiState(now)
      setProvider(providerOf(now.choice))
    }, fail)
  }, [])

  // One save at a time, in the order picked; only the last one's answer is shown.
  const saves = useRef({ n: 0, last: Promise.resolve() as Promise<unknown> })
  const save = async (c: ModelChoice) => {
    setError('')
    const n = ++saves.current.n
    // Another model of the AI in use shows at once. Another AI waits: what's asked after it reads the saved one.
    setAiState((now) => (now?.choice && providerOf(now.choice) === providerOf(c) ? { ...now, choice: c } : now))
    const saved = saves.current.last.then(() => setAi({ data: c }))
    saves.current.last = saved.catch(() => {})
    try {
      const choice = await saved
      if (n !== saves.current.n) return
      setAiState((now) => now && { ...now, choice })
      onChanged()
    } catch (e) {
      if (n !== saves.current.n) return
      fail(e)
      getAi().then(setAiState, () => {}) // what it still is
    }
  }

  if (!ai) return <p className="text-sm text-muted-foreground">{error || 'Loading…'}</p>
  const { choice: saved, pi } = ai
  const inUse = providerOf(saved)
  const startOf = (id: string, from = pi) => startsOn(id, from.models[id] ?? [])
  const choose = (id: string, from = pi) => save({ model: `${id}/${startOf(id, from)}` })
  const isSignedIn = (id: string) => (pi.loggedIn.includes(id))

  // A sign-in just done puts that AI to use; one found already there waits for the button.
  const onSignedIn = async (provider: string, fresh: boolean) => {
    try {
      const now = await getAi()
      setAiState(now)
      if (fresh && inUse !== provider && startOf(provider, now.pi)) await choose(provider, now.pi)
    } catch (e) {
      fail(e)
    }
  }

  const onSignedOut = () => {
    getAi().then(setAiState, fail)
    onChanged()
  }

  const pick = (id: string) => {
    setError('')
    setProvider(id === provider ? null : id)
  }
  const panel = (provider: string, name: string) => (
    <>
      {provider === 'local' ? (
        <LocalServer server={ai.local} inUse={inUse === 'local'} onSaved={() => void onSignedIn('local', false)} />
      ) : (
        <ProviderSignIn
          key={`${provider}-${pi.loggedIn.includes(provider)}`}
          provider={provider}
          name={name}
          apiKey={provider in API_KEYS}
          signedIn={isSignedIn(provider)}
          onSignedIn={(_, fresh) => void onSignedIn(provider, fresh)}
          onSignedOut={onSignedOut}
          inUse={inUse === provider}
        />
      )}
      {inUse === provider && next}
      {!saved || inUse !== provider ? (
        isSignedIn(provider) && (
          <Button size="sm" variant="outline" disabled={!startOf(provider)} onClick={() => void choose(provider)}>
            {provider === 'local' ? 'Use it' : `Use ${name}`}
          </Button>
        )
      ) : (
        <label className="block space-y-1 text-sm">
          <span>Default model</span>
          <ModelSelect ai={ai} value={saved.model} none={null} className="px-3" onChange={(model) => void save({ model })} />
        </label>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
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
          status={isSignedIn(id) ? (id === 'local' ? 'Connected' : 'Signed in') : undefined}
          problem={isSignedIn(id) ? undefined : id === 'local' ? 'Not connected' : 'Not signed in'}
          open={provider === id}
          onToggle={() => pick(id)}
        >
          {panel(id, label)}
        </Choice>
      ))}
    </ChoiceList>
  )

  return (
    <div className="space-y-7">
      <p className="text-sm text-muted-foreground">
        Jobs and replies run on{' '}
        <a href="https://github.com/earendil-works/pi" target="_blank" rel="noreferrer" className="text-primary underline">
          Pi
        </a>
        , an open source agent that comes with Nocha. Choose the AI it uses.
      </p>
      {inUse && (
        <ModelReview
          inUse={inUse}
          name={{ ...SUBSCRIPTIONS, ...API_KEYS, ...OWN }[inUse]?.[0] ?? inUse}
          pi={pi}
          onSaved={() => {
            onChanged()
            getAi().then(setAiState, fail) // the default may have been one of them
          }}
        />
      )}
      {list('Your subscription', SUBSCRIPTIONS)}
      {list('Or an API key, paid per use', API_KEYS)}
      {list('Or your own computer', OWN)}
      {pi.loggedIn.some((id) => !OWN_SEARCH.includes(id)) && (
        <SearchKey saved={ai.searchKey} onSaved={(searchKey) => setAiState((now) => now && { ...now, searchKey })} />
      )}
      {/* That row is folded, or no AI is chosen. */}
      {(!inUse || provider !== inUse) && next}
    </div>
  )
}
