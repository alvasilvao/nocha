// Phone & devices, in Settings (server/access.server.ts): Nocha's address (its own Tailscale,
// signed in once), then one way in for every device: a one-time link, a passkey (made there, or synced from another), a row in the list. The
// address is on the internet (Funnel) or, by choice, on the Tailscale network only; adding is the same.
import { askConfirm } from '#/components/Ask'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { encode } from 'uqr'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { changeFunnel, connectTailscale, getAccess, newPairLink, removeDevice, removePasskeyOf, retryTailscale, startTailscale } from '#/functions/access'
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

const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="text-primary underline" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
)

/** For a shell: in single quotes, whatever is in it. */
const quoted = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

/** How long the link shown still works. */
function TimeLeft({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.ceil((until - now) / 1000))
  return <span className="tabular-nums">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>
}

/** Whether something is on its way, so the panel looks again every 2 s. */
const waiting = (a: Access | null, pairing: boolean) =>
  !!a &&
  (pairing ||
    // Not up (yet): it may be starting, or started in a terminal now.
    (a.bundled.state === 'off' && !a.address) ||
    a.bundled.state === 'starting' ||
    (a.bundled.state === 'needs-login' && !!a.bundled.authUrl) ||
    (a.bundled.state === 'running' && a.bundled.wanted !== a.bundled.serving && !a.bundled.error))

export function PhoneAccess({ compact = false }: { compact?: boolean }) {
  const [a, setA] = useState<Access | null>(null)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false) // asked for a sign-in link: show that it's coming
  const [pair, setPair] = useState<{ url: string; expiresAt: number; private: boolean; asked: number } | null>(null)
  const [removing, setRemoving] = useState<Access['devices'][number] | null>(null)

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
    const added = pair && a.devices.find((d) => d.createdAt > pair.asked)
    if (added) {
      toast(`Added ${added.name}`)
      setPair(null)
    }
    if (pair && !added && Date.now() > pair.expiresAt) {
      toast('The link ran out: make a new one')
      setPair(null)
    }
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
  // Served as asked: a link made now opens. With an address of your own (nocha.toml's hosts), always.
  const ready = b.dnsName ? b.serving !== 'off' && b.serving === b.wanted : !!a.address
  const here = a.address ? new URL(a.address).hostname : null
  // Tailscale waits for the tailnet's owner to allow something, once: HTTPS first, then Funnel.
  const allow = b.state === 'running' && b.serving !== b.wanted ? b.enableUrl : null

  // Passkeys no device here is signed in with: still good to sign in, so they're shown.
  const unused = a.passkeys.filter((p) => !a.devices.some((d) => d.passkeyId === p.id))
  const at = (rpId: string) => (here && rpId !== here ? `Added at ${rpId}: add it again at the address Nocha has now` : null)
  const sharing = removing ? a.devices.filter((d) => d.passkeyId === removing.passkeyId && d.id !== removing.id).map((d) => d.name) : []
  const remove = (fn: () => Promise<unknown>) => {
    setRemoving(null)
    void act(fn, 'Removed')
  }

  const devices = (a.devices.length > 0 || unused.length > 0) && (
    <div className="space-y-2">
      <div className="text-sm font-medium">Your devices</div>
      <ul className="divide-y rounded-lg border">
        {a.devices.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <div className="truncate">
                {d.name || 'A device'}
                {d.here && <span className="text-muted-foreground"> · this one</span>}
              </div>
              <div className="text-xs text-muted-foreground">{at(d.rpId) ?? `Since ${when(d.createdAt)} · last used ${when(d.lastSeenAt)}`}</div>
            </div>
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${d.name}`} onClick={() => setRemoving(d)}>
              Remove
            </Button>
          </li>
        ))}
        {unused.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <div className="truncate">Passkey from {p.name}</div>
              <div className="text-xs text-muted-foreground">{at(p.rpId) ?? 'Not signed in anywhere, but it still can be'}</div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-label={`Remove the passkey from ${p.name}`}
              onClick={() => {
                void askConfirm({ title: `Remove the passkey from ${p.name}?`, body: 'It can’t sign in any more.', action: 'Remove', destructive: true }).then(
                  async (ok) => {
                    if (ok) await act(() => removePasskeyOf({ data: p.id }), 'Removed')
                  },
                )
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Dialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>It’s signed out at once, and its notifications stop.</DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            <b>Lost it?</b> Someone who can unlock it could sign in again with its passkey: remove that too.
            {sharing.length > 0 && ` It also signs out ${sharing.join(', ')}, which ${sharing.length > 1 ? 'use' : 'uses'} the same passkey; add ${sharing.length > 1 ? 'them' : 'it'} again with a new link.`}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => removing && remove(() => removePasskeyOf({ data: removing.passkeyId }))}>
              Remove its passkey too
            </Button>
            <Button onClick={() => removing && remove(() => removeDevice({ data: removing.id }))}>Sign it out</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

  if (b.state !== 'running' && b.state !== 'off')
    return (
      <div className="space-y-4 text-sm">
        <div className="space-y-3 rounded-lg border p-3">
          <div className="font-medium">First, give Nocha an address</div>
          <p className="text-muted-foreground">
            Sign in to Tailscale once, here. Your devices don’t need it: they open Nocha’s address, and only the ones you add get in.
          </p>
          {signIn}
        </div>
        {!compact && devices}
      </div>
    )

  if (!a.address) {
    const command = `${a.code ? `cd ${quoted(a.code)} && ` : ''}bin/nocha tailscale`
    return (
      <div className="space-y-2 text-sm">
        <p>Nocha’s Tailscale isn’t running. It’s what lets your other devices open Nocha.</p>
        {a.start.state === 'failed' && <p className="break-words text-destructive">It couldn’t start{a.start.problem ? `: ${a.start.problem}` : ''}</p>}
        {a.start.button ? (
          <Button disabled={busy || a.start.state === 'starting'} onClick={() => act(() => startTailscale())}>
            {a.start.state === 'starting' ? 'Starting Tailscale…' : a.start.state === 'failed' ? 'Try again' : 'Start Tailscale'}
          </Button>
        ) : (
          <>
            <p>Start it in a terminal on Nocha’s computer. This page follows.</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{command}</code>
              <CopyButton text={command} label="Copy command" />
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-3 rounded-lg border p-3">
        <div className="font-medium">Add a device</div>
        {!ready ? (
          allow ? (
            <>
              <p className="text-muted-foreground">
                Tailscale asks you to allow {b.https ? 'Funnel, which lets your devices reach Nocha from anywhere' : 'HTTPS for your network'}. Once; this page
                carries on by itself.
              </p>
              <Button asChild>
                <a href={allow} target="_blank" rel="noreferrer">
                  Allow in Tailscale
                </a>
              </Button>
            </>
          ) : b.error ? (
            <>
              <p className="text-destructive">Tailscale didn’t take it: {b.error}</p>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => retryTailscale())}>
                Try again
              </Button>
            </>
          ) : (
            <p className="text-muted-foreground">Setting up Nocha’s address…</p>
          )
        ) : pair ? (
          <div className="flex flex-wrap items-start gap-4">
            <QrCode text={pair.url} className="size-40 shrink-0 rounded" />
            <div className="min-w-52 flex-1 space-y-2">
              <p>
                Scan it with the phone, or open the link on the other computer, and make a passkey there (Face ID, a fingerprint or the device’s
                code). It works once, for another <TimeLeft until={pair.expiresAt} /> minutes.
              </p>
              {pair.private && <p>The device needs the Tailscale app on, signed in to your network.</p>}
              <p className="break-all text-xs text-muted-foreground">{pair.url}</p>
              <div className="flex gap-2">
                <CopyButton text={pair.url} label="Copy link" />
                <Button variant="ghost" size="sm" onClick={() => setPair(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <p className="text-muted-foreground">A phone or another computer, with a one-time link. This computer always gets in; any other device is added once.</p>
            <Button disabled={busy} onClick={() => act(async () => setPair({ ...(await newPairLink()), asked: Math.max(0, ...a.devices.map((d) => d.createdAt)) }))}>
              Add a device
            </Button>
          </>
        )}
        {ready && (
          <p className="text-xs text-muted-foreground">
            On the device, turn on notifications in Settings → Notifications (on an iPhone, add it to the home screen first).
          </p>
        )}
      </div>

      {devices}

      {!compact && (
        <div className="space-y-1">
          <div className="font-medium">Nocha’s address</div>
          <p>
            <Ext href={a.address}>{a.address}</Ext>
          </p>
        </div>
      )}

      {!compact && b.dnsName && (
        <div className="flex items-start gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <div className="font-medium">Only on my Tailscale network</div>
            <p className="text-muted-foreground">
              {b.wanted === 'tailnet'
                ? 'On: a device also needs the Tailscale app, signed in to your network.'
                : 'Off: your devices open Nocha from anywhere. The address is on the internet, and shows only a sign-in page to anyone else.'}
            </p>
          </div>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => changeFunnel({ data: b.wanted === 'tailnet' }))}>
            {b.wanted === 'tailnet' ? 'Turn off' : 'Turn on'}
          </Button>
        </div>
      )}
    </div>
  )
}
