import { useLoaderData } from '@tanstack/react-router'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { getPushConfig } from '#/functions/push'
import { canInstall, install, onInstallable } from '#/lib/install'
import { failed } from '#/lib/notice'
import { pushState, turnOn } from '#/lib/push'
import type { PushState } from '#/lib/push'
import { isCoarsePointer, isStandalone } from '#/lib/viewport'

const KEY = 'nocha-device-setup'

/**
 * What this device still needs, for Finish setting up (components/SetupList.tsx): the home screen (a phone
 * that was added, in its browser) and notifications, which a browser gives only from a tap. An iPhone gives
 * them only in the home screen app, so there they come after it. Not where they're blocked or can't be.
 * None on the server, and once put away on this device.
 */
export function useDeviceSteps() {
  const signedIn = useLoaderData({ from: '__root__', select: (d) => d.signedIn })
  const installable = useSyncExternalStore(onInstallable, canInstall, () => false)
  const [state, setState] = useState<PushState | null>(null)
  const [hidden, setHidden] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showing, setShowing] = useState(false)

  const look = async () => setState((await pushState()).state)
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(KEY) === 'hidden')
    } catch {
      setHidden(false)
    }
    void look()
    // Turned on in Settings, or allowed in the system's settings meanwhile.
    const again = () => document.visibilityState === 'visible' && void look()
    document.addEventListener('visibilitychange', again)
    window.addEventListener('nocha:push', look)
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('nocha:push', look)
    }
  }, [])

  const steps: ('home' | 'push')[] = []
  if (!hidden && state !== null) {
    if (signedIn && (state === 'install' || (installable && isCoarsePointer() && !isStandalone()))) steps.push('home')
    if (state === 'off') steps.push('push')
  }

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
      void look()
    }
  }

  return {
    steps,
    busy,
    showing,
    setShowing,
    home: () => (state === 'install' ? setShowing(true) : void act(install)),
    push: () =>
      void act(async () => {
        const { configured, publicKey } = await getPushConfig()
        if (!configured) throw new Error('Notifications aren’t set up on Nocha (Settings → Notifications)')
        await turnOn(publicKey)
        toast('Notifications on')
      }),
    hide: () => {
      setHidden(true)
      try {
        localStorage.setItem(KEY, 'hidden')
      } catch {}
    },
  }
}
