// Finish setting up: what a new install still needs, on top of the home list until it's done, or put away on
// this device (server/setup.server.ts), then what this device needs (hooks/use-device-steps.ts). Each row opens the place that
// does it, or does it. What's done stays, ticked, until its part of the list is.
import { Link, useLocation } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { Bell, BriefcaseBusiness, Check, History, MessageCircle, Mic, NotebookText, Smartphone, Sparkles, SquarePlus, UserRound, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import type { SetupStep } from '#/functions/welcome'
import { useDeviceSteps } from '#/hooks/use-device-steps'
import { DM_CHANNEL } from '#/lib/dm'
import { keptPick, pickSearch } from '#/lib/first-job'
import type { Pick } from '#/lib/welcome-examples'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

const FIRST: SetupStep[] = ['notes', 'history', 'claude', 'job']
const LATER: SetupStep[] = ['profile', 'dm', 'phone', 'voice']

export function SetupList({ left, done }: { left: SetupStep[]; done: SetupStep[] }) {
  const device = useDeviceSteps()
  const ui = useParts()
  // The example chosen on Welcome; read after the page shows, as the server can't know it.
  const [picked, setPicked] = useState<Pick | null>(null)
  const path = useLocation({ select: (l) => l.pathname })
  useEffect(() => setPicked(keptPick()), [path])
  // Never lit as the open page: these are things to do.
  const row = cn(sidebarRow, ui.panelLink, 'mx-1.5 px-2 data-[status=active]:bg-transparent data-[status=active]:text-muted-foreground')
  const deviceRow = cn(row, 'w-[calc(100%-0.75rem)] text-left')
  const count = left.length + device.steps.length
  if (device.hidden || count === 0) return null

  const hide = () => {
    device.hide()
    toast(left.length > 0 ? 'Hidden on this device. It’s in Nocha’s menu, for later.' : 'Hidden on this device. Notifications are in Settings, for later.')
  }

  const steps: Record<SetupStep, { name: string; icon: LucideIcon; link: LinkProps }> = {
    notes: { name: 'Choose your notes folder', icon: NotebookText, link: { to: '/settings', search: { section: 'notes' } } },
    history: { name: 'Keep a notes history', icon: History, link: { to: '/settings', search: { section: 'notes' } } },
    claude: { name: 'Sign in to your AI', icon: Sparkles, link: { to: '/settings', search: { section: 'claude' } } },
    job: { name: 'Superpower your notes', icon: BriefcaseBusiness, link: { to: '/new-job', search: pickSearch(picked) } },
    profile: { name: 'Choose your name and emoji', icon: UserRound, link: { to: '/settings', search: { section: 'profile' } } },
    dm: { name: 'DM an agent', icon: MessageCircle, link: { to: '/c/$channel', params: { channel: DM_CHANNEL } } },
    phone: { name: 'Add a phone or laptop', icon: Smartphone, link: { to: '/settings', search: { section: 'phone' } } },
    voice: { name: 'Choose how to dictate', icon: Mic, link: { to: '/settings', search: { section: 'voice' } } },
  }
  const show = (names: SetupStep[]) =>
    names
      .filter((s) => left.includes(s) || done.includes(s))
      .map((s) => {
        const { name, icon: Icon, link } = steps[s]
        const isDone = done.includes(s)
        return (
          <Link key={s} {...link} className={cn(row, isDone && 'opacity-60')}>
            {isDone ? <Check className={sidebarIcon} /> : <Icon className={sidebarIcon} />}
            <span className="flex-1 truncate">
              {name}
              {isDone && <span className="sr-only"> (done)</span>}
            </span>
          </Link>
        )
      })
  const starting = FIRST.some((s) => left.includes(s))
  const label = 'px-3.5 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground max-md:text-sm'

  return (
    // A card of its own: something to finish, not one more section of the list.
    <div className="mx-2 mt-3 mb-1 rounded-xl border border-sidebar-foreground/15 bg-[color-mix(in_oklch,var(--sidebar),white_7%)] pb-1.5">
      <div className="flex items-center pt-1 pr-1.5">
        <h2 className="flex h-8 flex-1 items-center gap-2 px-3.5 text-(length:--sidebar-size) font-semibold text-sidebar-foreground">
          Finish setting up
          <Badge className={ui.headCount} aria-label={`${count} left`}>
            {count}
          </Badge>
        </h2>
        <Button size="icon-sm" variant="ghost" title="Hide on this device" aria-label="Hide Finish setting up" onClick={hide}>
          <X />
        </Button>
      </div>
      {/* What Nocha needs to be of use, until it has it; then only the rest, which can wait. */}
      {starting && (
        <>
          <h3 className={label}>To get started</h3>
          {show(FIRST)}
        </>
      )}
      {(left.some((s) => LATER.includes(s)) || device.steps.length > 0) && (
        <>
          <h3 className={label}>When you want</h3>
          {show(LATER)}
        </>
      )}
      {/* What this device still needs: a tap does it, or says how. */}
      {device.steps.includes('home') && (
        <button type="button" className={deviceRow} disabled={device.busy} onClick={device.home}>
          <SquarePlus className={sidebarIcon} />
          <span className="flex-1 truncate">Add to your home screen</span>
        </button>
      )}
      {device.steps.includes('push') && (
        <button type="button" className={deviceRow} disabled={device.busy} onClick={device.push}>
          <Bell className={sidebarIcon} />
          <span className="flex-1 truncate">Turn on notifications</span>
        </button>
      )}
      <Dialog open={device.showing} onOpenChange={device.setShowing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Nocha to your home screen</DialogTitle>
            <DialogDescription>It opens as an app there, and can send you notifications.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>In Safari, tap Share, then Add to Home Screen.</li>
            <li>Open Nocha from there and sign in with the same passkey.</li>
            <li>Tap Turn on notifications in its list.</li>
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  )
}
