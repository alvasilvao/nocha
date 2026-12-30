// Settings → AI: what runs jobs and answers. You pick whose subscription or API key to use and sign in;
// the program that runs it (Claude Code for Claude, pi for the rest) follows from that and is only named.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Choice, ChoiceList } from '#/components/ChoiceList'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'
import { LocalServer } from '#/components/LocalServer'
import { ModelReview } from '#/components/ModelReview'
import { ModelSelect } from '#/components/ModelSelect'
import { SearchKey } from '#/components/SearchKey'
import { Button } from '#/components/ui/button'
import { startsOn } from '#/lib/claude-models'
import { getAi, setAi } from '#/functions/claude-login'
import type { Ai, Engine } from '#/functions/claude-login'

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
const OWN: Names = {
  local: ['Local model', 'Ollama, LM Studio, llama.cpp or another server of yours'],
}
/** Those with a web search of their own (lib/pi_run.py's NATIVE_SEARCH, and Claude). */
const OWN_SEARCH = ['openai', 'openai-codex']
/** The one in use, or null while none is chosen. */
const providerOf = (c: Engine | null) => (!c ? null : c.engine === 'pi' ? c.model.split('/')[0]! : 'claude')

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
  const save = async (c: Engine) => {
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
  const choose = (id: string, from = pi) => save(id === 'claude' ? { engine: 'claude', model: '' } : { engine: 'pi', model: `${id}/${startOf(id, from)}` })
  const isSignedIn = (id: string) => (id === 'claude' ? ai.claude : pi.loggedIn.includes(id))

  // A sign-in just done puts that AI to use; one found already there waits for the button.
  const onSignedIn = async (provider: string, fresh: boolean) => {
    if (provider === 'claude') {
      setAiState((now) => now && { ...now, claude: true })
      if (fresh && inUse !== 'claude') await choose('claude')
      else onChanged()
      return
    }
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
        <ClaudeSignIn
          key={`${provider}-${pi.loggedIn.includes(provider)}`}
          provider={provider === 'claude' ? null : provider}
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
          <Button size="sm" variant="outline" disabled={provider !== 'claude' && !startOf(provider)} onClick={() => void choose(provider)}>
            {provider === 'local' ? 'Use it' : `Use ${name}`}
          </Button>
        )
      ) : (
        <label className="block space-y-1 text-sm">
          <span>Default model</span>
          <ModelSelect ai={ai} value={saved.model} none={provider === 'claude' ? 'Let Claude Code choose' : null} className="px-3" onChange={(model) => void save({ engine: saved.engine, model })} />
        </label>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Nocha runs {provider === 'local' ? 'it' : name} with {provider === 'claude' ? 'Claude Code' : 'pi'}.</p>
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
