import { useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'
import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '#/components/ui/button'
import { useCanStepBack } from '#/hooks/use-can-step-back'
import { isUnavailable } from '#/lib/errors'
import { deviceOffline, useOffline } from '#/lib/offline'
import { cn } from '#/lib/utils'

/**
 * A page that couldn't load, in its place. The router's default error view (router.tsx): in the
 * pane, the rest of the app staying; and the whole screen when even the layout couldn't load
 * (__root.tsx, `full`).
 *
 * Nocha not answering (offline, or restarting after a deploy: lib/errors.ts) isn't an error: it
 * says which, checks every few seconds, and loads the page again by itself once Nocha answers.
 * It's a page this device hasn't kept (public/sw.js keeps the ones opened before), so there's always a
 * way back to those: Back and Home.
 * Anything else: what went wrong, with Try again, Reload and Home.
 */
export function RouteError({ error, reset, full = false }: ErrorComponentProps & { full?: boolean }) {
  const router = useRouter()
  const canGoBack = useCanStepBack()
  useOffline() // re-rendered when the connection changes
  const offline = deviceOffline()
  const unavailable = isUnavailable(error)
  const [checking, setChecking] = useState(false)
  const [tries, setTries] = useState(0)

  const retry = () => {
    reset()
    void router.invalidate()
  }

  useEffect(() => {
    if (!unavailable) {
      console.error(error)
      return
    }
    // Nocha back: the page again. A file the service worker leaves alone, so it's Nocha answering.
    let stop = false
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return
      setChecking(true)
      const ok = await fetch('/offline-assets.json', { cache: 'no-store' }).then((r) => r.ok, () => false)
      if (stop) return
      setChecking(false)
      setTries((n) => n + 1)
      if (ok) retry()
    }
    const timer = setInterval(check, 3000)
    document.addEventListener('visibilitychange', check)
    return () => {
      stop = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per error
  }, [error, unavailable])

  // 'down': Nocha answered 5xx (a restart); otherwise no answer at all (offline, or the machine).
  const restarting =
    unavailable && !offline && error instanceof Error && !/^NOCHA_UNAVAILABLE:offline|fetch|load failed|network/i.test(error.message)

  const box = (icon: React.ReactNode, title: string, body: React.ReactNode, actions: React.ReactNode) => (
    <div className={cn('grid place-items-center px-6 text-center', full ? 'min-h-dvh' : 'min-h-[50vh] py-16')}>
      <div className="max-w-sm">
        <div className="mx-auto mb-4 grid size-11 place-items-center rounded-full bg-muted text-muted-foreground">{icon}</div>
        <h1 className="text-base font-semibold">{title}</h1>
        <div className="mt-1.5 text-sm text-muted-foreground">{body}</div>
        <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </div>
  )

  if (unavailable)
    return box(
      restarting ? <RefreshCw className={cn('size-5', checking && 'animate-spin')} /> : <CloudOff className="size-5" />,
      offline ? 'You’re offline' : restarting ? 'Nocha is restarting' : 'Nocha can’t be reached',
      <>
        <p>
          {restarting
            ? 'Probably an update going in. This page opens by itself in a moment.'
            : 'This page isn’t saved on this device yet. It opens by itself once Nocha answers.'}{' '}
          Pages you’ve opened before still work.
        </p>
        {tries > 10 && <p className="mt-2 text-xs">Still waiting…</p>}
      </>,
      <>
        <Button variant="outline" size="sm" onClick={retry}>
          Try now
        </Button>
        {canGoBack && !full && (
          <Button variant="ghost" size="sm" onClick={() => router.history.back()}>
            Back
          </Button>
        )}
        {/* The whole app failed: started again, from the copy of Home the service worker keeps. */}
        <Button variant="ghost" size="sm" onClick={() => (full ? location.assign('/') : router.history.push('/'))}>
          Home
        </Button>
      </>,
    )

  const message = error instanceof Error ? error.message : String(error ?? '')
  return box(
    <AlertTriangle className="size-5" />,
    'Something went wrong',
    <>
      <p>This page couldn’t load. Trying again usually works; if it keeps happening, it’s a bug.</p>
      {message && (
        <pre className="mt-3 max-h-32 overflow-auto rounded-md border bg-muted/50 px-3 py-2 text-left font-mono text-xs whitespace-pre-wrap select-text">
          {message}
        </pre>
      )}
    </>,
    <>
      <Button size="sm" onClick={retry}>
        Try again
      </Button>
      <Button variant="outline" size="sm" onClick={() => location.reload()}>
        Reload
      </Button>
      {!full && (
        <Button variant="ghost" size="sm" onClick={() => router.history.push('/')}>
          Home
        </Button>
      )}
    </>,
  )
}
