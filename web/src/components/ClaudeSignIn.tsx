// Claude's sign-in, in the page (Settings → Claude, the Welcome flow): whether Claude Code is signed
// in here, and if not, a link to sign in with and a box for the code it gives (bin/claude-login).
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '#/components/ui/button'
import { beginClaudeLogin, finishClaudeLogin, getClaudeStatus, stopClaudeLogin } from '#/functions/claude-login'
import type { ClaudeStatus } from '#/functions/claude-login'

type Step = { at: 'checking' } | { at: 'status'; s: ClaudeStatus } | { at: 'starting' } | { at: 'code'; url: string; error?: string } | { at: 'sending'; url: string }

export function ClaudeSignIn({ onSignedIn }: { onSignedIn?: (s: ClaudeStatus) => void }) {
  const [step, setStep] = useState<Step>({ at: 'checking' })
  const [code, setCode] = useState('')

  const check = () =>
    getClaudeStatus().then(
      (s) => {
        setStep({ at: 'status', s })
        if (s.loggedIn) onSignedIn?.(s)
      },
      (e) => setStep({ at: 'status', s: { loggedIn: false, error: e instanceof Error ? e.message : String(e) } }),
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  useEffect(() => void check(), [])

  const start = async () => {
    setStep({ at: 'starting' })
    try {
      const { url } = await beginClaudeLogin()
      setStep({ at: 'code', url })
    } catch (e) {
      setStep({ at: 'status', s: { loggedIn: false, error: e instanceof Error ? e.message : String(e) } })
    }
  }

  const send = async (url: string) => {
    setStep({ at: 'sending', url })
    try {
      const s = await finishClaudeLogin({ data: code })
      if (s.loggedIn) {
        setCode('')
        setStep({ at: 'status', s })
        onSignedIn?.(s)
      } else setStep({ at: 'code', url, error: s.said || s.error || 'Not signed in: try the code again, or start over' })
    } catch (e) {
      setStep({ at: 'code', url, error: e instanceof Error ? e.message : String(e) })
    }
  }

  if (step.at === 'checking') return <p className="text-sm text-muted-foreground">Checking Claude…</p>

  if (step.at === 'status') {
    const s = step.s
    if (s.loggedIn)
      return (
        <p className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-emerald-600" /> Signed in{s.email ? ` as ${s.email}` : ''}
          {s.subscription ? ` (${s.subscription})` : s.authMethod ? ` (${s.authMethod})` : ''}.
        </p>
      )
    return (
      <div className="space-y-2">
        <p className="text-sm">
          Claude isn’t signed in here, so jobs can’t run and nothing answers in threads. Sign in with your Claude
          subscription: you open a link, sign in, and paste back the code it shows.
        </p>
        <p className="text-xs text-muted-foreground">
          Or sign in from a terminal on the computer Nocha runs on: <code>bin/nocha exec claude auth login</code>
        </p>
        {s.error && <p className="text-xs text-muted-foreground">({s.error})</p>}
        <Button size="sm" onClick={start}>
          Sign in to Claude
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

  const url = step.url
  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline">
            Open Claude’s sign-in page <ExternalLink className="size-3.5" />
          </a>{' '}
          and sign in.
        </li>
        <li>Copy the code it shows, and paste it here:</li>
      </ol>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.trim()) void send(url)
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="The code"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 font-mono text-sm"
        />
        <Button size="sm" type="submit" disabled={!code.trim() || step.at === 'sending'}>
          {step.at === 'sending' ? <Loader2 className="size-4 animate-spin" /> : 'Sign in'}
        </Button>
      </form>
      {step.at === 'code' && step.error && <p className="text-sm text-red-600 dark:text-red-400">{step.error}</p>}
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
