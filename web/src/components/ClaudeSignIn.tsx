// Signing in, in the page (Settings → AI): Claude (bin/claude-login), or with a provider, pi (bin/pi-login):
// a link to sign in with, and a box for what it gives back.
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { beginClaudeLogin, finishClaudeLogin, getClaudeStatus, stopClaudeLogin } from '#/functions/claude-login'
import type { ClaudeStatus, Link } from '#/functions/claude-login'

type Step = { at: 'checking' } | { at: 'status'; s: ClaudeStatus } | { at: 'starting' } | { at: 'code'; link: Link; error?: string } | { at: 'sending'; link: Link }

export function ClaudeSignIn({
  onSignedIn,
  provider = null,
  signedIn,
  name = 'Claude',
  apiKey = false,
}: {
  /** fresh: signed in just now, not found signed in already. */
  onSignedIn?: (s: ClaudeStatus, fresh: boolean) => void
  provider?: string | null
  signedIn?: boolean
  name?: string
  apiKey?: boolean
}) {
  const [step, setStep] = useState<Step>({ at: 'checking' })
  const [code, setCode] = useState('')

  const check = () =>
    (provider ? Promise.resolve({ loggedIn: !!signedIn, authMethod: provider }) : getClaudeStatus()).then(
      (s) => {
        setStep({ at: 'status', s })
        if (s.loggedIn) onSignedIn?.(s, false)
      },
      (e) => setStep({ at: 'status', s: { loggedIn: false, error: e instanceof Error ? e.message : String(e) } }),
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  useEffect(() => void check(), [])

  const start = async () => {
    setStep({ at: 'starting' })
    try {
      const link = await beginClaudeLogin({ data: provider })
      setStep({ at: 'code', link })
    } catch (e) {
      setStep({ at: 'status', s: { loggedIn: false, error: e instanceof Error ? e.message : String(e) } })
    }
  }

  const send = async (link: Link) => {
    setStep({ at: 'sending', link })
    try {
      const s = await finishClaudeLogin({ data: code })
      if (s.loggedIn) {
        setCode('')
        setStep({ at: 'status', s })
        onSignedIn?.(s, true)
      } else setStep({ at: 'code', link, error: s.said || s.error || 'Not signed in: try again, or start over' })
    } catch (e) {
      setStep({ at: 'code', link, error: e instanceof Error ? e.message : String(e) })
    }
  }

  if (step.at === 'checking') return <p className="text-sm text-muted-foreground">Checking the sign-in…</p>

  if (step.at === 'status') {
    const s = step.s
    if (s.loggedIn)
      return (
        <p className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-success" /> Signed in{s.email ? ` as ${s.email}` : ''}
          {s.subscription ? ` (${s.subscription})` : ''}.
        </p>
      )
    return (
      <div className="space-y-2">
        {!provider && <p className="text-sm">With your Claude subscription: open a link, then paste back a code.</p>}
        {s.error && <p className="text-xs text-muted-foreground">({s.error}) In a terminal instead: <code>bin/nocha exec claude auth login</code></p>}
        <Button size="sm" onClick={start}>
          {apiKey ? `Add ${name} API key` : `Sign in to ${name}`}
        </Button>
      </div>
    )
  }

  if (step.at === 'starting')
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Getting a sign-in link…
      </p>
    )

  const link = step.link
  const paste = !provider || link.code
  return (
    <div className="space-y-3">
      {link.enter && (
        <div className="space-y-1.5">
          <p className="text-sm">Copy this code:</p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="select-all font-mono text-xl font-semibold tracking-wider">{link.enter}</code>
            <CopyButton text={link.enter} label="Copy code" />
          </div>
        </div>
      )}
      <p className="text-sm">
        <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline">
          Open the sign-in page <ExternalLink className="size-3.5" />
        </a>{' '}
        {link.enter ? 'and paste the code there. Then come back here.' : link.say || 'Sign in, then copy the code it shows and paste it here.'}
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!paste || code.trim()) void send(link)
        }}
      >
        {paste && (
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste it here"
            autoComplete="off"
            spellCheck={false}
            className="field min-w-0 flex-1 px-3 py-1.5 font-mono text-sm"
          />
        )}
        <Button size="sm" type="submit" disabled={(paste && !code.trim()) || step.at === 'sending'}>
          {step.at === 'sending' ? <Loader2 className="size-4 animate-spin" /> : paste ? 'Sign in' : 'I’ve signed in'}
        </Button>
      </form>
      {step.at === 'code' && step.error && <p className="text-sm text-destructive">{step.error}</p>}
      <button
        type="button"
        className="text-xs text-muted-foreground underline"
        onClick={() => void stopClaudeLogin().then(() => check())}
      >
        Cancel
      </button>
    </div>
  )
}
