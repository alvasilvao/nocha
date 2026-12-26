// Settings → AI: a model on a server of your own (server/local-model.server.ts).
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { forgetLocalServer, saveLocalServer } from '#/functions/claude-login'
import type { LocalServer as Server } from '#/functions/claude-login'

const field = 'field w-full min-w-0 px-3 py-1.5 text-sm'

export function LocalServer({ server, inUse, onSaved }: { server: Server; inUse: boolean; onSaved: (s: Server) => void }) {
  const [url, setUrl] = useState(server.url)
  const [key, setKey] = useState('')
  const [context, setContext] = useState(String(server.context))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const act = async (f: () => Promise<Server>) => {
    setBusy(true)
    setError('')
    try {
      const s = await f()
      setUrl(s.url)
      setKey('')
      setContext(String(s.context))
      onSaved(s)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        void act(() => saveLocalServer({ data: { url, key, context: Number(context) } }))
      }}
    >
      <p className="text-sm text-muted-foreground">
        Any server with OpenAI’s chat API. What a job works on goes to that address. The model must be able to use tools, and small ones often get jobs wrong.
      </p>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Address, e.g. http://localhost:11434" aria-label="Address" autoComplete="off" spellCheck={false} className={field} />
      <input
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder={server.url ? 'Key, if it wants one (type it again)' : 'Key, if it wants one'}
        aria-label="Key"
        autoComplete="off"
        className={field}
      />
      <label className="block space-y-1 text-sm">
        <span>Context size, in tokens</span>
        <input value={context} onChange={(e) => setContext(e.target.value)} inputMode="numeric" className={field} />
        <span className="block text-xs text-muted-foreground">The same as the server’s own setting: 32768 or more is best.</span>
      </label>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={busy || !url.trim()}>
          {busy ? 'Trying it…' : server.url ? 'Save changes' : 'Connect'}
        </Button>
        {server.url && !inUse && (
          <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => void act(() => forgetLocalServer())}>
            Remove
          </Button>
        )}
      </div>
      {(error || server.error) && <p className="text-sm text-destructive">{error || server.error}</p>}
    </form>
  )
}
