// The Notifications section of /settings: this device's state with Turn on / Turn off / Send test,
// and every device that gets them. Logic in lib/push.ts.
import { Body, Group, Row } from '#/components/settings/parts'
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

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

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
    <>
      <Group title="This device">
        {!config.configured ? (
          <Body className="text-destructive">
            Not set up on Nocha: put the <code className="rounded bg-muted px-1">VAPID_…</code> keys in <code className="rounded bg-muted px-1">.env</code> in
            the data folder (<code className="rounded bg-muted px-1">~/nocha</code>) and restart it.
          </Body>
        ) : state === 'install' ? (
          <Body>
            On an iPhone, notifications work in the Home Screen app only: in Safari, Share › <b>Add to Home Screen</b>, then open Nocha from there and come back
            here. (Already there from before? Remove it and add it again: the old one can’t get notifications.)
          </Body>
        ) : state === 'unsupported' ? (
          <Body className="text-muted-foreground">This browser can’t receive push notifications.</Body>
        ) : state === 'denied' ? (
          <Body>Blocked on this device. Allow them in the system settings (iPhone: Settings › Notifications › Nocha), then reload.</Body>
        ) : state === 'off' ? (
          <Row label="Notifications" hint="Off on this device">
            <Button size="sm" disabled={busy} onClick={() => act(async () => setEndpoint(await turnOn(config.publicKey)), 'Notifications on')}>
              Turn on
            </Button>
          </Row>
        ) : state === 'on' ? (
          <Row label="Notifications" hint="On for this device">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => test(endpoint ?? undefined)}>
              Send test
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(turnOff, 'Notifications off')}>
              Turn off
            </Button>
          </Row>
        ) : (
          <Row label="Notifications" hint="Looking…" />
        )}
      </Group>

      {config.devices.length > 0 && (
        <Group title="Devices that get them" list>
          {config.devices.map((d) => (
            <li key={d.endpoint}>
              <Row
                label={
                  <>
                    {d.label || 'Device'}
                    {d.endpoint === endpoint && <span className="font-normal text-muted-foreground"> · this one</span>}
                  </>
                }
                hint={`Since ${when(d.createdAt)}${d.lastOkAt ? ` · last delivered ${when(d.lastOkAt)}` : ''}${d.lastError ? ` · failing: ${d.lastError}` : ''}`}
              >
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
              </Row>
            </li>
          ))}
        </Group>
      )}
    </>
  )
}
