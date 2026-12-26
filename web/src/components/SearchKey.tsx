// Settings → AI: web search for the models without one of their own (lib/websearch.py). It works without a key.
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { saveSearchKey } from '#/functions/claude-login'

export function SearchKey({ saved, onSaved }: { saved: boolean; onSaved: (saved: boolean) => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (value: string) => {
    setBusy(true)
    setError('')
    try {
      await saveSearchKey({ data: value })
      setKey('')
      onSaved(!!value)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Web search</h3>
      <p className="text-sm text-muted-foreground">
        Claude and OpenAI search the web themselves. Other models use Exa, and what they search for goes to Exa. It’s free up to a limit; with{' '}
        <a href="https://dashboard.exa.ai/api-keys" target="_blank" rel="noreferrer" className="text-primary underline">
          a key
        </a>{' '}
        they can search more.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (key.trim()) void save(key.trim())
        }}
      >
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={saved ? 'Paste a new key' : 'Exa key (optional)'}
          aria-label="Exa key"
          className="field w-full min-w-0 px-3 py-1.5 text-sm"
        />
        <Button size="sm" type="submit" disabled={busy || !key.trim()}>
          {saved ? 'Replace' : 'Save'}
        </Button>
      </form>
      {saved && (
        <Button size="sm" variant="ghost" className="-ml-2.5" disabled={busy} onClick={() => void save('')}>
          Remove key
        </Button>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </section>
  )
}
