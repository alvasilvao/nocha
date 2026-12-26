import { useLoaderData } from '@tanstack/react-router'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { getPushConfig } from '#/functions/push'
import type { SetupStep } from '#/functions/welcome'
import { canInstall, install, onInstallable } from '#/lib/install'
import { isLookStep, isWantStep } from '#/lib/look-around'
import { failed } from '#/lib/notice'
import { pushState, turnOn } from '#/lib/push'
import type { PushState } from '#/lib/push'
import { isCoarsePointer, isStandalone } from '#/lib/viewport'

// Finish setting up folded to its heading: on this device only. ('hidden' is what its ✕ kept, when it had
// one: a list put away then is back, folded.)
const KEY = 'nocha-device-setup'
const listeners = new Set<() => void>()
const onFolded = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
let foldedNow: boolean | null = null // where nothing can be kept (storage blocked): until the page is loaded again
const isFolded = () => {
  try {
    return foldedNow ?? localStorage.getItem(KEY) === 'hidden'
  } catch {
    return foldedNow ?? false
  }
}
const fold = (folded: boolean) => {
  foldedNow = folded
  try {
    if (folded) localStorage.setItem(KEY, 'hidden')
    else localStorage.removeItem(KEY)
  } catch {}
  for (const f of listeners) f()
}

// "I'll do these later", which put off all the optional steps on this device when they weren't skipped one by one:
// still so where it was pressed.
const isLater = () => {
  try {
    return localStorage.getItem('nocha-setup-later') === '1'
  } catch {
    return false
  }
}

/** Whether this device's list has a step: the shortcuts only on a computer (once the device says so), and not the
 * optional ones where they were put off. */
export function useStepHere() {
  const later = useSyncExternalStore(onFolded, isLater, () => false)
  const computer = useSyncExternalStore(onFolded, () => !isCoarsePointer(), () => false)
  return (s: SetupStep) => (s === 'keys' ? computer : !later || !isWantStep(s) || isLookStep(s))
}

// The device's own steps skipped: on this device only, so a phone added afterwards is still asked.
export type DeviceStep = 'home' | 'push'
const SKIP_KEY = 'nocha-setup-skipped'
let skippedNow: string | null = null // as foldedNow
const skippedSteps = () => {
  try {
    return skippedNow ?? localStorage.getItem(SKIP_KEY) ?? ''
  } catch {
    return skippedNow ?? ''
  }
}
const skipHere = (steps: DeviceStep[], skip: boolean) => {
  const rest = skippedSteps().split(' ').filter((s) => s && !steps.includes(s as DeviceStep))
  skippedNow = [...rest, ...(skip ? steps : [])].join(' ')
  try {
    localStorage.setItem(SKIP_KEY, skippedNow)
  } catch {}
  for (const f of listeners) f()
}

/**
 * What this device still needs, for Finish setting up (components/SetupList.tsx): the home screen (a phone
 * that was added, in its browser) and notifications, which a browser gives only from a tap. An iPhone gives
 * them only in the home screen app, so there they come after it. Not where they're blocked or can't be.
 * None on the server. `folded`: only the list's heading shows on this device.
 */
export function useDeviceSteps() {
  const signedIn = useLoaderData({ from: '__root__', select: (d) => d.signedIn })
  const installable = useSyncExternalStore(onInstallable, canInstall, () => false)
  const [state, setState] = useState<PushState | null>(null)
  const folded = useSyncExternalStore(onFolded, isFolded, () => false)
  // On the server, as if put off: the optional rows then appear once the device says, rather than vanish.
  const later = useSyncExternalStore(onFolded, isLater, () => true)
  const skipped = useSyncExternalStore(onFolded, skippedSteps, () => '').split(' ')
  const [busy, setBusy] = useState(false)
  const [showing, setShowing] = useState(false)

  const look = async () => setState((await pushState()).state)
  useEffect(() => {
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

  const steps: DeviceStep[] = []
  if (state !== null) {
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
    steps: later ? [] : steps.filter((s) => !skipped.includes(s)),
    folded,
    later,
    skip: skipHere,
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
    toggle: () => fold(!folded),
  }
}
