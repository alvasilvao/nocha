// Phone & devices, in Settings (server/access.server.ts): Nocha's address (its own Tailscale,
// signed in once), then one way in for every device: a one-time link, a passkey (made there, or synced from another), a row in the list. The
// address is on the internet (Funnel) or, by choice, on the Tailscale network only; adding is the same.
import { Body, Group, Row, SwitchRow } from '#/components/settings/parts'
import { askConfirm } from '#/components/Ask'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { encode } from 'uqr'
import { CopyButton } from '#/components/CopyButton'
import { HowTo } from '#/components/HowTo'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { changeFunnel, connectTailscale, getAccess, newPairLink, removeDevice, removePasskeyOf, retryTailscale, setAdmin, startTailscale } from '#/functions/access'
import type { Access } from '#/functions/access'
import { failed } from '#/lib/notice'
import { shortDate } from '#/lib/dates'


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

/** What Tailscale does here, for who hasn't heard of it: Funnel, and who gets in. */
const HowItWorks = () => (
  <HowTo title="How it works">
    <p>
      Nocha runs on your computer, which other devices can’t reach by themselves. <Ext href="https://tailscale.com">Tailscale</Ext> is a service that connects
      devices securely. Nocha comes with it, and uses its <Ext href="https://tailscale.com/kb/1223/funnel">Funnel</Ext> to get a web address of its own.
    </p>
    <ol className="list-decimal space-y-2 pl-5">
      <li>A device opens Nocha’s address, from anywhere.</li>
      <li>Tailscale passes the connection on to this computer. It’s encrypted all the way, so Tailscale can’t read your notes.</li>
      <li>Nocha asks for a passkey. Only the devices you add have one; anyone else sees just a sign-in page.</li>
    </ol>
    <p>
      Your notes stay on this computer, so it has to be on and online. Rather not be on the internet? Once Nocha has its address, turn on{' '}
      <b className="font-medium">Only on my Tailscale network</b>: each device then needs the Tailscale app too.
    </p>
  </HowTo>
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
  const [restricted, setRestricted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false) // asked for a sign-in link: show that it's coming
  const [pair, setPair] = useState<{ url: string; expiresAt: number; private: boolean; asked: number } | null>(null)
  const [removing, setRemoving] = useState<Access['devices'][number] | null>(null)

  const load = async () => {
    try {
      const next = await getAccess()
      setRestricted(next === null)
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

  if (restricted) return <Body>To manage Nocha remotely, enable admin access for your passkey on the host computer in Settings → Phone &amp; devices.</Body>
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
    <>
      {a.local && (
        <Group title="Remote admin access" list>
          {a.passkeys.map((p) => (
            <li key={p.id}>
              <SwitchRow
                label={p.name || 'Passkey'}
                hint={`Added ${shortDate(p.createdAt)} · ${p.rpId}. All devices using this passkey can manage updates, folders and remote access when enabled.`}
                checked={p.admin}
                disabled={busy}
                onChange={(enabled) => void act(() => setAdmin({ data: { id: p.id, enabled } }))}
              />
            </li>
          ))}
        </Group>
      )}
      <Group title="Your devices" list>
        {a.devices.map((d) => (
          <li key={d.id}>
            <Row
              label={
                <>
                  {d.name || 'A device'}
                  {d.here && <span className="font-normal text-muted-foreground"> · this one</span>}
                </>
              }
              hint={at(d.rpId) ?? `Since ${shortDate(d.createdAt)} · last used ${shortDate(d.lastSeenAt)}`}
            >
              <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${d.name}`} onClick={() => setRemoving(d)}>
                Remove
              </Button>
            </Row>
          </li>
        ))}
        {unused.map((p) => (
          <li key={p.id}>
            <Row label={`Passkey from ${p.name}`} hint={at(p.rpId) ?? 'Not signed in anywhere, but it still can be'}>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Remove the passkey from ${p.name}`}
                onClick={() => {
                  void askConfirm({
                    title: `Remove the passkey from ${p.name}?`,
                    body: 'It can’t sign in any more.',
                    action: 'Remove',
                    destructive: true,
                  }).then(async (ok) => {
                    if (ok) await act(() => removePasskeyOf({ data: p.id }), 'Removed')
                  })
                }}
              >
                Remove
              </Button>
            </Row>
          </li>
        ))}
      </Group>
      <Dialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>It’s signed out at once, and its notifications stop.</DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            <b>Lost it?</b> Someone who can unlock it could sign in again with its passkey: remove that too.
            {sharing.length > 0 &&
              ` It also signs out ${sharing.join(', ')}, which ${sharing.length > 1 ? 'use' : 'uses'} the same passkey; add ${sharing.length > 1 ? 'them' : 'it'} again with a new link.`}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => removing && remove(() => removePasskeyOf({ data: removing.passkeyId }))}>
              Remove its passkey too
            </Button>
            <Button onClick={() => removing && remove(() => removeDevice({ data: removing.id }))}>Sign it out</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
        Sign in, or make a free account (Google, GitHub, Microsoft or Apple). Nocha joins your tailnet as a machine called “nocha”. This page carries on by
        itself.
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
      <>
        <Group title="First, give Nocha an address">
          <Body>
            <p className="text-muted-foreground">
              You need a Tailscale account, which is free for personal use. Sign in once, here. Your other devices don’t need the account or the app: they open
              Nocha’s address, and only the ones you add get in.
            </p>
            {signIn}
          </Body>
          <HowItWorks />
        </Group>
        {!compact && devices}
      </>
    )

  if (!a.address) {
    const command = `${a.code ? `cd ${quoted(a.code)} && ` : ''}bin/nocha tailscale`
    return (
      <Group title="Nocha’s address">
        <Body>
          <p>Nocha’s Tailscale isn’t running. It’s what lets your other devices open Nocha. You need a Tailscale account, which is free for personal use.</p>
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
        </Body>
        <HowItWorks />
      </Group>
    )
  }

  return (
    <>
      <Group title="Add a device" note={ready && 'Then turn on Settings → Notifications there (on an iPhone, add Nocha to the home screen first).'}>
        <Body>
          {!ready ? (
            allow ? (
              <>
                <p className="text-muted-foreground">
                  Tailscale asks you to allow {b.https ? 'Funnel, which lets your devices reach Nocha from anywhere' : 'HTTPS for your network'}. Once; this
                  page carries on by itself.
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
                  Scan it with the phone, or open the link on the other computer, and make a passkey there (Face ID, a fingerprint or the device’s code). It
                  works once, for another <TimeLeft until={pair.expiresAt} /> minutes.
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
              <p className="text-muted-foreground">A phone or another computer, with a one-time link.</p>
              <Button
                disabled={busy}
                onClick={() => act(async () => setPair({ ...(await newPairLink()), asked: Math.max(0, ...a.devices.map((d) => d.createdAt)) }))}
              >
                Add a device
              </Button>
            </>
          )}
        </Body>
      </Group>

      {devices}

      {!compact && (
        <Group title="Nocha’s address">
          <Row label={<Ext href={a.address}>{a.address}</Ext>} />
          {b.dnsName && (
            <SwitchRow
              label="Only on my Tailscale network"
              hint={
                b.wanted === 'tailnet'
                  ? 'A device also needs the Tailscale app, signed in to your network.'
                  : 'The address is on the internet. Anyone else sees only a sign-in page.'
              }
              checked={b.wanted === 'tailnet'}
              disabled={busy}
              onChange={(on) => void act(() => changeFunnel({ data: !on }))}
            />
          )}
          {b.dnsName && <HowItWorks />}
        </Group>
      )}
    </>
  )
}
