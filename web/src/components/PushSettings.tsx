// The Notifications section of /settings: this device's state with Turn on / Turn off / Send test,
// and every device that gets them. Logic in lib/push.ts.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import type { Device } from '#/server/push.server'
import type { PushState } from '#/lib/push'
import { removePushDevice, sendTestPush } from '#/functions/push'
import { pushState, turnOff, turnOn } from '#/lib/push'
import { failed } from '#/lib/notice'

type Config = { configured: boolean; publicKey: string; devices: Device[] }

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function PushSettings({ config }: { config: Config }) {
  const router = useRouter()
  const [state, setState] = useState<PushState | null>(null) // null: not known yet (server render)
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    const s = await pushState()
    setState(s.state)
    setEndpoint(s.endpoint)
  }
  useEffect(() => void refresh(), [])

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      if (done) toast(done)
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
      await refresh()
      router.invalidate()
    }
  }

  const test = (to?: string) =>
    act(async () => {
      const r = await sendTestPush({ data: { endpoint: to } })
      if (!r.sent) throw new Error('Not delivered: see the device list')
    }, 'Test sent')

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-base font-semibold">Notifications</h3>
        <p className="text-sm text-muted-foreground">
          New posts and alerts on this device, even with Nocha closed. Per channel: its menu (right-click, or
          long-press on a phone) › Turn off notifications.
        </p>
      </div>

      {!config.configured ? (
        <p className="text-sm text-destructive">
          Not set up on Nocha: put the <code className="rounded bg-muted px-1">VAPID_…</code> keys in{' '}
          <code className="rounded bg-muted px-1">.env</code> in the data folder (<code className="rounded bg-muted px-1">~/nocha</code>) and restart it.
        </p>
      ) : state === 'install' ? (
        <p className="text-sm">
          On an iPhone, notifications work in the Home Screen app only: in Safari, Share › <b>Add to Home Screen</b>,
          then open Nocha from there and come back here. (Already there from before? Remove it and add it again: the old one can’t get notifications.)
        </p>
      ) : state === 'unsupported' ? (
        <p className="text-sm text-muted-foreground">This browser can’t receive push notifications.</p>
      ) : state === 'denied' ? (
        <p className="text-sm">
          Blocked on this device. Allow them in the system settings (iPhone: Settings › Notifications › Nocha), then
          reload.
        </p>
      ) : state === 'off' ? (
        <Button disabled={busy} onClick={() => act(async () => setEndpoint(await turnOn(config.publicKey)), 'Notifications on')}>
          Turn on notifications
        </Button>
      ) : state === 'on' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">On for this device.</span>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => test(endpoint ?? undefined)}>
            Send test
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(turnOff, 'Notifications off')}>
            Turn off
          </Button>
        </div>
      ) : null}

      {config.devices.length > 0 && (
        <div className="space-y-1">
          <div className="text-sm font-medium">Devices</div>
          <ul className="divide-y rounded-lg border">
            {config.devices.map((d) => (
              <li key={d.endpoint} className="flex items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {d.label || 'Device'}
                    {d.endpoint === endpoint && <span className="text-muted-foreground"> · this one</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    Since {when(d.createdAt)}
                    {d.lastOkAt ? ` · last delivered ${when(d.lastOkAt)}` : ''}
                    {d.lastError ? ` · failing: ${d.lastError}` : ''}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      if (d.endpoint === endpoint) await turnOff()
                      else await removePushDevice({ data: { endpoint: d.endpoint } })
                    }, 'Removed')
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
