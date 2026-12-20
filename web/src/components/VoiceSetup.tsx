// Voice: Nocha's own transcription (a key, pasted here) or none, using the phone's or computer's own
// dictation (every box takes dictated text). Welcome's voice step and Settings → Voice.
import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { saveVoiceKey } from '#/functions/voice'

export function VoiceSetup({ keySet, onSaved }: { keySet: boolean; onSaved?: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(keySet)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await saveVoiceKey({ data: key })
      setDone(true)
      setKey('')
      onSaved?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted-foreground">Two ways to talk instead of typing. Both are fine, and you can change later.</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        <li>
          <b className="text-foreground">Your device’s own dictation</b>, nothing to set up: the mic on the iPhone or
          Android keyboard, or an app like Wispr Flow or macOS dictation on a computer. Every box in Nocha takes it.
        </li>
        <li>
          <b className="text-foreground">Nocha’s own</b>: a mic button in notes and #daily, and voice captures (“task
          buy milk” becomes a to-do). It uses Meta’s Muse Voice Transcribe, about $0.18 an hour of audio, with your key.
        </li>
      </ul>
      {done ? (
        <p className="flex items-center gap-2">
          <Check className="size-4 text-emerald-600" /> Nocha’s voice is on. Settings → Voice shows what it costs.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="API key, for Nocha’s own voice"
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5"
          />
          <Button size="sm" onClick={save} disabled={busy || !key.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : 'Save key'}
          </Button>
        </div>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
