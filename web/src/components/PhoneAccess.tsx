// Reaching Nocha from the phone, for Settings → Phone and Welcome's Phone step (server/access.server.ts):
// connect the Tailscale shipped with Nocha (a sign-in link), Funnel on or off, the steps on the phone (it
// gets in first, the home screen last), and the devices with a passkey: remove one, sign out on this one.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { encode } from 'uqr'
import { Button } from '#/components/ui/button'
import { changeFunnel, connectTailscale, getAccess, newPairLink, removeDevice, retryTailscale } from '#/functions/access'
import type { Access } from '#/functions/access'
import { failed } from '#/lib/notice'

const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** A QR code, drawn from its modules (no markup from elsewhere). */
export function QrCode({ text, className }: { text: string; className?: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 })
  let d = ''
  data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)))
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} shapeRendering="crispEdges" role="img" aria-label="QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-muted px-1">{children}</code>

const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="text-primary underline" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
)

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{n}</span>
    <div className="min-w-0 flex-1 space-y-2">
      <div className="font-medium">{title}</div>
      {children}
    </div>
  </li>
)

const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => toast('Copied'))

/** Whether something is on its way, so the panel looks again every 2 s. */
const waiting = (a: Access | null, pairing: boolean) =>
  !!a &&
  (pairing ||
    a.bundled.state === 'starting' ||
    (a.bundled.state === 'needs-login' && !!a.bundled.authUrl) ||
    (a.bundled.state === 'running' && a.bundled.wanted !== a.bundled.serving && !a.bundled.error))

export function PhoneAccess({ compact = false }: { compact?: boolean }) {
  const [a, setA] = useState<Access | null>(null)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false) // asked for a sign-in link: show that it's coming
  const [pair, setPair] = useState<{ url: string; expiresAt: number; had: number } | null>(null)

  const load = async () => {
    try {
      const next = await getAccess()
      setA(next)
      return next
    } catch (e) {
      failed(e)
      return null
    }
  }
  useEffect(() => void load(), [])

  // Look again while something's on its way: the sign-in, a serve request, a device being added.
  useEffect(() => {
    if (!waiting(a, !!pair) && !(asked && a?.bundled.state === 'needs-login')) return
    const t = setTimeout(() => void load(), 2000)
    return () => clearTimeout(t)
  }, [a, pair, asked])

  // A device was added with the link shown: say so, and put the link away.
  useEffect(() => {
    if (!a) return
    if (pair && a.passkeys.length > pair.had) {
      const added = a.passkeys[a.passkeys.length - 1]
      toast(`Added ${added.name}`)
      setPair(null)
    }
    if (pair && Date.now() > pair.expiresAt) setPair(null)
  }, [a, pair])

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      if (done) toast(done)
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
      await load()
    }
  }

  if (!a) return <p className="text-sm text-muted-foreground">Looking…</p>
  const b = a.bundled
  // Funnel asked for (by default, once signed in) and not on yet; with Tailscale's link when it waits
  // for the tailnet's owner to allow it (HTTPS first: that link is for certificates).
  const waitingFunnel = b.wanted === 'funnel' && b.serving !== 'funnel'
  const funnelLink = waitingFunnel && b.https ? b.enableUrl : null

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    location.assign('/login')
  }

  const home = (
    <Step n={3} title="Then add it to the home screen">
      <p className="text-muted-foreground">
        Once Nocha opens on the phone. iPhone: Share → Add to Home Screen. Android: the browser’s menu → Install app. Open it from there
        {a.anywhere ? ', sign in once more with the same passkey,' : ''} and turn on notifications in Settings → Notifications.
      </p>
    </Step>
  )

  // What to do on the phone, in order: it gets in first, the home screen comes last. With Funnel a pairing
  // link is the way in; without it that link wouldn't open, and a phone on the tailnet needs none.
  const steps = a.address && (
    <ol className="space-y-4 rounded-lg border p-3 text-sm">
      {a.anywhere ? (
        <>
          <Step n={1} title="Give the phone access">
            {pair ? (
              <div className="flex flex-wrap items-start gap-4">
                <QrCode text={pair.url} className="size-40 shrink-0 rounded" />
                <div className="min-w-52 flex-1 space-y-2">
                  <p>Scan it with the phone’s camera, or open the link on the device. Works once, for 10 minutes.</p>
                  <p className="break-all text-xs text-muted-foreground">{pair.url}</p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => copy(pair.url)}>
                      Copy link
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setPair(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <p className="text-muted-foreground">A one-time link, for a phone or another computer. No Tailscale needed on it.</p>
                <Button
                  size="sm"
                  variant={a.passkeys.length ? 'outline' : 'default'}
                  disabled={busy}
                  onClick={() => act(async () => setPair({ ...(await newPairLink()), had: a.passkeys.length }))}
                >
                  {a.passkeys.length ? 'Add another device' : 'Add a device'}
                </Button>
              </>
            )}
          </Step>
          <Step n={2} title="Make a passkey on it">
            <p className="text-muted-foreground">
              The link asks for Face ID, a fingerprint or the device’s code. The device shows up here when it’s in.
            </p>
          </Step>
        </>
      ) : (
        <>
          <Step n={1} title="Put the phone on your tailnet">
            <p className="text-muted-foreground">
              Install the <Ext href="https://tailscale.com/download">Tailscale app</Ext>, sign in
              {a.tailnetLogin ? <> as <b className="font-medium text-foreground">{a.tailnetLogin}</b></> : ' to the same account'}, and turn it on.
            </p>
          </Step>
          <Step n={2} title="Open Nocha on it">
            <div className="flex flex-wrap items-start gap-4">
              <QrCode text={a.address} className="size-32 shrink-0 rounded" />
              <div className="min-w-52 flex-1 space-y-2">
                <p className="break-all">
                  <Ext href={a.address}>{a.address}</Ext>
                </p>
                <p className="text-muted-foreground">It opens straight away, with no passkey. If it doesn’t load, Tailscale is off on that device.</p>
              </div>
            </div>
          </Step>
        </>
      )}
      {home}
    </ol>
  )

  const devices = (a.passkeys.length > 0 || a.here === 'passkey') && (
    <div className="space-y-2">
      <div className="text-sm font-medium">Devices with a passkey</div>
      {a.passkeys.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {a.passkeys.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate">{p.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  Added {when(p.createdAt)}
                  {p.lastUsedAt ? ` · last used ${when(p.lastUsedAt)}` : ''}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (confirm(`Remove ${p.name}? It’s signed out at once, and needs a new link to come back.`))
                    void act(() => removeDevice({ data: p.id }), 'Removed')
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {a.here === 'passkey' && (
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          Sign out on this device
        </Button>
      )}
    </div>
  )

  // Signing in the Tailscale shipped with Nocha: ask for a link, then open it.
  const signIn = b.authUrl ? (
    <>
      <Button asChild>
        <a href={b.authUrl} target="_blank" rel="noreferrer">
          Sign in to Tailscale
        </a>
      </Button>
      <p className="text-muted-foreground">
        Sign in, or make a free account (Google, GitHub, Microsoft or Apple). Nocha joins your tailnet as a machine called
        “nocha”. This page carries on by itself.
      </p>
    </>
  ) : (
    <Button
      disabled={busy || asked}
      onClick={() =>
        act(async () => {
          setAsked(true)
          await connectTailscale()
        })
      }
    >
      {asked ? 'Getting a sign-in link…' : 'Connect Tailscale'}
    </Button>
  )

  // Served by the computer's own Tailscale (bin/nocha phone): Funnel is turned on there, not from here.
  if (a.hostTailscale) {
    const command = `bin/nocha phone ${a.anywhere ? '--no-funnel' : '--funnel'}`
    return (
      <div className="space-y-4">
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <div className="font-medium">{a.anywhere ? 'Any device can reach Nocha' : 'Only devices with Tailscale on can reach Nocha'}</div>
          <p className="text-muted-foreground">
            {a.anywhere
              ? 'From anywhere, with a passkey (Funnel). To keep it to your tailnet, run this in Nocha’s folder on its computer:'
              : 'For a device without Tailscale, turn on Funnel: the address is then on the internet, and opens only with a passkey. Run this in Nocha’s folder on its computer:'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Code>{command}</Code>
            <Button variant="outline" size="sm" onClick={() => copy(command)}>
              Copy
            </Button>
          </div>
        </div>
        {b.state !== 'off' && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <div className="font-medium">Use Nocha’s own address</div>
            <p className="text-muted-foreground">
              {a.address} is this computer’s name. Nocha comes with its own Tailscale: signed in, it’s at an address of its own (nocha.…ts.net)
              that moves with it to another computer, and any device can open it with a passkey (Funnel). Do it before adding devices:
              passkeys, notifications and the home screen app belong to the address.
            </p>
            {signIn}
          </div>
        )}
        {steps}
        {!compact && devices}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {a.ownerChanged && (
        <p className="text-sm text-destructive">
          Tailscale is now signed in as {b.owner}, not {a.owner}, who Nocha trusts. Devices on this tailnet need a passkey. If that’s
          you, put {b.owner} in nocha.toml’s <Code>tailscale_users</Code>.
        </p>
      )}

      {b.state === 'off' ? (
        <p className="text-sm">
          Tailscale isn’t running next to Nocha. It comes with it: <Code>bin/nocha update</Code> starts it (or, already set up with
          Tailscale on this computer, <Code>bin/nocha phone</Code>).
        </p>
      ) : b.state !== 'running' ? (
        <div className="space-y-3 text-sm">
          <p>
            Nocha comes with its own Tailscale: sign it in to put Nocha on your tailnet, with HTTPS and an address that stays the same.
            Nothing to install here, and nothing on the phone: Funnel comes on with it, so any device opens the address and signs in with a passkey.
          </p>
          {signIn}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            {a.address ? (
              <>
                Nocha’s address: <a className="font-medium text-primary underline" href={a.address}>{a.address}</a>. It stays the same while
                this Tailscale stays signed in.
              </>
            ) : (
              'On your tailnet.'
            )}
          </p>
          {b.enableUrl && !funnelLink ? (
            <div className="space-y-2 rounded-lg border p-3">
              <p>
                HTTPS certificates need turning on for your tailnet, once:{' '}
                <Ext href={b.enableUrl}>turn it on</Ext>. This carries on by itself after.
              </p>
            </div>
          ) : b.error ? (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-destructive">Tailscale didn’t take it: {b.error}</p>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => retryTailscale())}>
                Try again
              </Button>
            </div>
          ) : b.wanted !== b.serving && !waitingFunnel ? (
            <p className="text-muted-foreground">Setting it up…</p>
          ) : null}

          <div className="flex items-start gap-3 rounded-lg border p-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">Reach it from anywhere (Funnel)</div>
              <p className="text-muted-foreground">
                {b.serving === 'funnel'
                  ? 'On: any device opens the address, with no Tailscale app, and signs in with its passkey. Tailscale passes the encrypted connection through without reading it.'
                  : funnelLink
                    ? 'Almost on: Tailscale asks the tailnet’s owner to allow Funnel, once. Until then, only devices on your tailnet reach it.'
                    : waitingFunnel
                      ? 'Turning on…'
                      : 'Off: only devices on your tailnet reach it. On, any device opens the address with no Tailscale app, and signs in with a passkey. Tailscale passes the encrypted connection through without reading it.'}
              </p>
              {b.serving !== 'funnel' && !waitingFunnel && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Without a passkey, only the sign-in page answers.
                </p>
              )}
            </div>
            {funnelLink ? (
              <Button size="sm" asChild>
                <a href={funnelLink} target="_blank" rel="noreferrer">
                  Allow in Tailscale
                </a>
              </Button>
            ) : (
              <Button
                size="sm"
                variant={b.serving === 'funnel' ? 'outline' : 'default'}
                disabled={busy || b.wanted !== b.serving}
                onClick={() => act(() => changeFunnel({ data: b.serving !== 'funnel' }), b.serving === 'funnel' ? 'Funnel off' : undefined)}
              >
                {b.serving === 'funnel' ? 'Turn off' : waitingFunnel ? 'Turning on…' : 'Turn on'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Once it's served; not for the seconds while Funnel comes on, which changes the steps. */}
      {b.state === 'running' && b.serving !== 'off' && (!waitingFunnel || funnelLink || b.error) && steps}
      {b.state === 'running' && devices}
    </div>
  )
}
