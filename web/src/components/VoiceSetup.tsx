// Settings → Voice: who writes out what you say (your device, or a provider Nocha's mic uses), and each
// provider's key, to add, replace or remove.
import { useLoaderData } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Choice, ChoiceList } from '#/components/ChoiceList'
import { Button } from '#/components/ui/button'
import { chooseVoice, forgetVoiceKey, saveCustomVoice, saveVoiceKey } from '#/functions/voice'
import type { Choice as Voice, ProviderId } from '#/server/voice-providers.server'

const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
    {children}
  </a>
)
const field = 'field w-full min-w-0 px-3 py-1.5 text-sm'

type Info = { id: ProviderId; name: string; hint: (musePrice: number) => string; goes: string; keys?: string }
const PROVIDERS: Info[] = [
  { id: 'muse', name: 'Meta Muse', hint: (p) => `Words appear as you speak · about $${p.toFixed(2)} an hour`, goes: 'Recordings go to Meta.', keys: 'https://dev.meta.ai' },
  { id: 'openai', name: 'OpenAI', hint: () => 'Words appear when you stop · about $0.27 an hour', goes: 'Recordings go to OpenAI.', keys: 'https://platform.openai.com/api-keys' },
  { id: 'groq', name: 'Groq', hint: () => 'Words appear when you stop · about $0.04 an hour', goes: 'Recordings go to Groq.', keys: 'https://console.groq.com/keys' },
  { id: 'elevenlabs', name: 'ElevenLabs', hint: () => 'Words appear when you stop · about $0.20 an hour', goes: 'Recordings go to ElevenLabs.', keys: 'https://elevenlabs.io/app/settings/api-keys' },
  { id: 'mistral', name: 'Mistral', hint: () => 'Words appear when you stop · about $0.21 an hour', goes: 'Recordings go to Mistral.', keys: 'https://console.mistral.ai/api-keys' },
  { id: 'deepgram', name: 'Deepgram', hint: () => 'Words appear when you stop · about $0.26 an hour', goes: 'Recordings go to Deepgram.', keys: 'https://console.deepgram.com' },
  { id: 'custom', name: 'Your own server', hint: () => 'Any OpenAI-compatible transcription address', goes: 'Recordings go to the address you give.' },
]

type Props = { chosen: Voice; setUp: ProviderId[]; custom: { url: string; model: string }; musePrice: number; onSaved: () => void }

export function VoiceSetup({ chosen, setUp, custom, musePrice, onSaved }: Props) {
  // The device's is what there is until one is chosen (Finish setting up asks).
  const unchosen = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('voice') })
  const [open, setOpen] = useState<Voice | null>(chosen)
  const [key, setKey] = useState('')
  const [url, setUrl] = useState(custom.url)
  const [model, setModel] = useState(custom.model)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: Voice) => {
    setOpen(open === id ? null : id)
    setKey('')
    setError(null)
  }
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
  const failed = error && <p className="text-sm text-destructive">{error}</p>
  const chooser = (id: Voice) => (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => chooseVoice({ data: id }))}>
      Use this
    </Button>
  )
  const keyInput = (placeholder: string) => (
    <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={placeholder} aria-label="API key" className={field} />
  )
  const save = (label: string, ready: boolean) => (
    <Button size="sm" type="submit" disabled={busy || !ready}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : label}
    </Button>
  )

  const panel = ({ id, goes, keys }: Info) => {
    const has = setUp.includes(id)
    return (
      <>
        <p className="text-sm text-muted-foreground">
          {goes}
          {keys && (
            <>
              {' '}
              <Ext href={keys}>Get a key</Ext>.
            </>
          )}
        </p>
        {id === 'custom' ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void act(() => saveCustomVoice({ data: { url, model, key } }))
            }}
          >
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Address, e.g. http://192.168.1.20:8000/v1" aria-label="Address" className={field} />
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model" aria-label="Model" className={field} />
            {keyInput(has ? 'Key, if it wants one (type it again)' : 'Key, if it wants one')}
            {save(has ? 'Save changes' : 'Save', !!(url.trim() && model.trim()))}
          </form>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (key.trim()) void act(() => saveVoiceKey({ data: { provider: id, key } }))
            }}
          >
            {keyInput(has ? 'Paste a new key' : 'API key')}
            {save(has ? 'Replace' : 'Save', !!key.trim())}
          </form>
        )}
        {has && (
          <div className="flex gap-2">
            {chosen !== id && chooser(id)}
            <Button size="sm" variant="ghost" className={chosen === id ? '-ml-2.5' : undefined} disabled={busy} onClick={() => void act(() => forgetVoiceKey({ data: id }))}>
              {id === 'custom' ? 'Remove' : 'Remove key'}
            </Button>
          </div>
        )}
        {failed}
      </>
    )
  }

  return (
    <div className="space-y-4">
      <ChoiceList title="Free">
        <Choice name="Your device’s dictation" hint="Built into your phone or computer" inUse={chosen === 'device' && !unchosen} open={open === 'device'} onToggle={() => toggle('device')}>
          <ul className="list-disc space-y-1 pl-5 text-sm">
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
          {(chosen !== 'device' || unchosen) && chooser('device')}
          {failed}
        </Choice>
      </ChoiceList>
      <ChoiceList title="A mic button in Nocha">
        {PROVIDERS.map((p) => (
          <Choice key={p.id} name={p.name} hint={p.hint(musePrice)} inUse={chosen === p.id} status={setUp.includes(p.id) ? 'Key saved' : undefined} open={open === p.id} onToggle={() => toggle(p.id)}>
            {panel(p)}
          </Choice>
        ))}
      </ChoiceList>
    </div>
  )
}
