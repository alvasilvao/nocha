// On this device: what's left once it's been added (a passkey), on top of its home list, one thing at a
// time. The home screen first on a phone (an iPhone gets notifications only in the app there), then
// notifications, which a browser gives only from a tap. Put away with ✕, on this device.
import { useLoaderData } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import { getPushConfig } from '#/functions/push'
import { canInstall, install, onInstallable } from '#/lib/install'
import { failed } from '#/lib/notice'
import { pushState, turnOn } from '#/lib/push'
import type { PushState } from '#/lib/push'
import { isCoarsePointer, isStandalone } from '#/lib/viewport'

type Ask = 'home' | 'push'
const KEY = 'nocha-device-setup'
/** What was put away on this device ("home", "push"). */
const away = (): string[] => {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',')
  } catch {
    return []
  }
}

export function DeviceSetup() {
  const signedIn = useLoaderData({ from: '__root__', select: (d) => d.signedIn })
  const installable = useSyncExternalStore(onInstallable, canInstall, () => false)
  const [state, setState] = useState<PushState | null>(null)
  const [hidden, setHidden] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!signedIn) return
    setHidden(away())
    void pushState().then((s) => setState(s.state))
  }, [signedIn])
  if (!signedIn || state === null) return null

  const phone = isCoarsePointer() && !isStandalone()
  const ask: Ask | null =
    (state === 'install' || (phone && installable)) && !hidden.includes('home') ? 'home' : state === 'off' && !hidden.includes('push') ? 'push' : null
  if (!ask) return null

  const hide = () => {
    const next = [...hidden, ask].filter(Boolean)
    setHidden(next)
    try {
      localStorage.setItem(KEY, next.join(','))
    } catch {}
  }
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
      setState((await pushState()).state)
    }
  }

  return (
    <section aria-label="On this device" className="mx-2 mt-3 space-y-2 rounded-lg border bg-background p-3 text-sm text-foreground">
      <div className="flex items-start gap-2">
        <div className="flex-1 font-medium">{ask === 'home' ? 'Add Nocha to your home screen' : 'Turn on notifications'}</div>
        <Button size="icon-sm" variant="ghost" className="-mt-1 -mr-1" aria-label="Not now" title="Not now" onClick={hide}>
          <X />
        </Button>
      </div>
      {ask === 'push' ? (
        <>
          <p className="text-muted-foreground">New posts and answers on this device, even with Nocha closed.</p>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const { configured, publicKey } = await getPushConfig()
                if (!configured) throw new Error('Notifications aren’t set up on Nocha (Settings → Notifications)')
                await turnOn(publicKey)
                toast('Notifications on')
              })
            }
          >
            Turn on
          </Button>
        </>
      ) : state === 'install' ? (
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In Safari, tap Share, then Add to Home Screen.</li>
          <li>Open Nocha from there and sign in with the same passkey.</li>
          <li>It then offers notifications.</li>
        </ol>
      ) : (
        <>
          <p className="text-muted-foreground">It opens as an app, full screen.</p>
          <Button size="sm" disabled={busy} onClick={() => void act(install)}>
            Install
          </Button>
        </>
      )}
    </section>
  )
}
