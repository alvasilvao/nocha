// Settings → Voice, while Nocha has no key of its own: what your device already does, or Nocha's own
// transcription, with a key pasted here.
import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { chooseOwnDictation, saveVoiceKey } from '#/functions/voice'

const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
    {children}
  </a>
)

export function VoiceSetup({ own, onSaved }: { own: boolean; onSaved: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      setKey('')
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-2 rounded-lg border p-3">
        <div className="font-medium">Your device’s own dictation</div>
        <p className="text-muted-foreground">Free, and works in every box.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>iPhone, Android:</b> the mic on the keyboard.
          </li>
          <li>
            <b>Mac:</b> System Settings → Keyboard → Dictation.
          </li>
          <li>
            <b>Windows:</b> Win + H.
          </li>
          <li>
            <b>An app:</b> <Ext href="https://wisprflow.ai">Wispr Flow</Ext> or <Ext href="https://superwhisper.com">Superwhisper</Ext>.
          </li>
        </ul>
        {own ? (
          <p className="flex items-center gap-2">
            <Check className="size-4 text-emerald-600" /> You use this one.
          </p>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => chooseOwnDictation())}>
            I’ll use this
          </Button>
        )}
      </div>

      <div className="space-y-2 rounded-lg border p-3">
        <div className="font-medium">Muse Voice Transcribe, in Nocha</div>
        <p className="text-muted-foreground">
          Adds a mic button: talk into a note, or say “task buy milk” for a to-do. About $0.18 an hour. Recordings go to Meta.
        </p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Sign in at <Ext href="https://dev.meta.ai">dev.meta.ai</Ext> and create an API key.
          </li>
          <li>Paste it here:</li>
        </ol>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (key.trim()) void act(() => saveVoiceKey({ data: key }))
          }}
        >
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="API key"
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5"
          />
          <Button size="sm" type="submit" disabled={busy || !key.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : 'Save'}
          </Button>
        </form>
      </div>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
