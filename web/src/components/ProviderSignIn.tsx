import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { askConfirm } from '#/components/Ask'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { beginProviderLogin, finishProviderLogin, getLoginProgress, signOutOfAi, stopProviderLogin } from '#/functions/ai-login'
import type { AiStatus, Link } from '#/functions/ai-login'

type Step = { at: 'checking' } | { at: 'status'; s: AiStatus } | { at: 'starting' } | { at: 'code'; link: Link; error?: string } | { at: 'sending'; link: Link }

export function ProviderSignIn({
  onSignedIn,
  onSignedOut,
  inUse = false,
  provider,
  signedIn,
  name,
  apiKey = false,
}: {
  /** fresh: signed in just now, not found signed in already. */
  onSignedIn?: (s: AiStatus, fresh: boolean) => void
  /** Set where it can be signed out of. */
  onSignedOut?: () => void
  /** Jobs and answers run on it. */
  inUse?: boolean
  provider: string
  signedIn?: boolean
  name: string
  apiKey?: boolean
}) {
  const [step, setStep] = useState<Step>({ at: 'checking' })
  const [code, setCode] = useState('')
  const [out, setOut] = useState<{ busy: boolean; error?: string }>({ busy: false })

  const check = () => setStep({ at: 'status', s: { loggedIn: !!signedIn, authMethod: provider } })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  useEffect(() => void check(), [])

  // Nothing to paste back: it goes on by itself once they've signed in. A failed look (a phone that was
  // away, Nocha restarting) is tried again.
  const waiting = step.at === 'code' && !step.link.code
  const look = useEffectEvent(async (left: () => boolean) => {
    const p = await getLoginProgress({ data: provider }).catch(() => null)
    if (left() || !p || p.going) return
    const s: AiStatus = p.ok ? { loggedIn: true, authMethod: provider } : { loggedIn: false, error: p.said || 'Not signed in: try again' }
    setStep({ at: 'status', s })
    if (p.ok) onSignedIn?.(s, true)
  })
  useEffect(() => {
    if (!waiting) return
    let left = false
    let t: ReturnType<typeof setTimeout>
    const next = () => {
      t = setTimeout(() => void look(() => left).then(() => !left && next()), 2000)
    }
    next()
    return () => {
      left = true
      clearTimeout(t)
    }
  }, [waiting])

  const signOut = async () => {
    const ok = await askConfirm({
      title: apiKey ? `Remove the ${name} key?` : `Sign out of ${name}?`,
      body: inUse ? 'It’s the AI in use: jobs and answers stop until you sign in again or use another.' : 'You can sign in again at any time.',
      action: apiKey ? 'Remove key' : 'Sign out',
      destructive: true,
    })
    if (!ok) return
    setOut({ busy: true })
    try {
      await signOutOfAi({ data: provider })
      setOut({ busy: false })
      setStep({ at: 'status', s: { loggedIn: false } })
      onSignedOut?.()
    } catch (e) {
      setOut({ busy: false, error: e instanceof Error ? e.message : String(e) })
    }
  }

  const start = async () => {
    setStep({ at: 'starting' })
    try {
      const link = await beginProviderLogin({ data: provider })
      setStep({ at: 'code', link })
    } catch (e) {
      setStep({ at: 'status', s: { loggedIn: false, error: e instanceof Error ? e.message : String(e) } })
    }
  }

  const send = async (link: Link) => {
    setStep({ at: 'sending', link })
    try {
      const s = await finishProviderLogin({ data: code })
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
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Check className="size-4 text-success" />
            <span>
              {apiKey ? 'Key saved' : 'Signed in'}
            </span>
            {onSignedOut && (
              <Button size="sm" variant="ghost" disabled={out.busy} onClick={() => void signOut()}>
                {out.busy ? 'One moment…' : apiKey ? 'Remove key' : 'Sign out'}
              </Button>
            )}
          </div>
          {out.error && <p className="text-sm text-destructive">{out.error}</p>}
        </div>
      )
    return (
      <div className="space-y-2">
        {s.error && <p className="text-sm text-destructive">{s.error}</p>}
        <Button size="sm" onClick={start}>
          {apiKey ? `Add ${name} key` : `Sign in to ${name}`}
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
        {link.enter ? 'and paste the code there.' : link.say || (waiting ? 'and sign in there.' : 'Sign in, then copy the code it shows and paste it here.')}
      </p>
      {waiting ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin" /> Waiting for you to sign in there. This page goes on by itself.
        </p>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.trim()) void send(link)
          }}
        >
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste it here"
            autoComplete="off"
            spellCheck={false}
            className="field min-w-0 flex-1 px-3 py-1.5 font-mono text-sm"
          />
          <Button size="sm" type="submit" disabled={!code.trim() || step.at === 'sending'}>
            {step.at === 'sending' ? <Loader2 className="size-4 animate-spin" /> : apiKey ? 'Save key' : 'Sign in'}
          </Button>
        </form>
      )}
      {step.at === 'code' && step.error && <p className="text-sm text-destructive">{step.error}</p>}
      <button
        type="button"
        className="text-xs text-muted-foreground underline"
        onClick={() => void stopProviderLogin().then(() => check())}
      >
        Cancel
      </button>
    </div>
  )
}
