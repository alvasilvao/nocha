// Finish setting up: what a new install still needs, on top of the home list until it's done, or put away on
// this device (server/setup.server.ts), then what this device needs (hooks/use-device-steps.ts). Each row opens the place that
// does it, or does it.
import { Link } from '@tanstack/react-router'
import { Bell, BriefcaseBusiness, MessageCircle, Mic, NotebookText, Smartphone, Sparkles, SquarePlus, UserRound, X } from 'lucide-react'
import { toast } from 'sonner'
import { sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import type { SetupStep } from '#/functions/welcome'
import { useDeviceSteps } from '#/hooks/use-device-steps'
import { DM_CHANNEL } from '#/lib/dm'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

export function SetupList({ left }: { left: SetupStep[] }) {
  const device = useDeviceSteps()
  const ui = useParts()
  // Never lit as the open page: these are things to do.
  const row = cn(sidebarRow, ui.panelLink, 'mx-1.5 px-2 data-[status=active]:bg-transparent data-[status=active]:text-muted-foreground')
  const deviceRow = cn(row, 'w-[calc(100%-0.75rem)] text-left')
  const count = left.length + device.steps.length
  if (device.hidden || count === 0) return null

  const hide = () => {
    device.hide()
    toast(left.length > 0 ? 'Hidden on this device. It’s in Nocha’s menu, for later.' : 'Hidden on this device. Notifications are in Settings, for later.')
  }

  const rows: Record<SetupStep, React.ReactNode> = {
    notes: (
      <Link key="notes" to="/settings" search={{ section: 'notes' }} className={row}>
        <NotebookText className={sidebarIcon} />
        <span className="flex-1 truncate">Set up your notes</span>
      </Link>
    ),
    profile: (
      <Link key="profile" to="/settings" search={{ section: 'profile' }} className={row}>
        <UserRound className={sidebarIcon} />
        <span className="flex-1 truncate">Choose your name and emoji</span>
      </Link>
    ),
    claude: (
      <Link key="claude" to="/settings" search={{ section: 'claude' }} className={row}>
        <Sparkles className={sidebarIcon} />
        <span className="flex-1 truncate">Sign in to your AI</span>
      </Link>
    ),
    dm: (
      <Link key="dm" to="/c/$channel" params={{ channel: DM_CHANNEL }} className={row}>
        <MessageCircle className={sidebarIcon} />
        <span className="flex-1 truncate">DM an agent</span>
      </Link>
    ),
    job: (
      <Link key="job" to="/new-job" search={{ what: undefined }} className={row}>
        <BriefcaseBusiness className={sidebarIcon} />
        <span className="flex-1 truncate">Add a first job</span>
      </Link>
    ),
    voice: (
      <Link key="voice" to="/settings" search={{ section: 'voice' }} className={row}>
        <Mic className={sidebarIcon} />
        <span className="flex-1 truncate">Choose how to dictate</span>
      </Link>
    ),
    phone: (
      <Link key="phone" to="/settings" search={{ section: 'phone' }} className={row}>
        <Smartphone className={sidebarIcon} />
        <span className="flex-1 truncate">Add a phone or laptop</span>
      </Link>
    ),
  }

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
      {left.map((s) => rows[s])}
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
