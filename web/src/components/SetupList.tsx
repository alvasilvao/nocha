// Finish setting up: what's left of Welcome, on top of the home list until it's done or put away
// (server/setup.server.ts), then what this device needs (hooks/use-device-steps.ts). Each row opens the place that
// does it, or does it.
import { Link, useRouter } from '@tanstack/react-router'
import { Bell, BriefcaseBusiness, MessageCircle, NotebookText, Smartphone, Sparkles, SquarePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { hideSetupList } from '#/functions/welcome'
import type { SetupStep } from '#/functions/welcome'
import { useDeviceSteps } from '#/hooks/use-device-steps'
import { DM_CHANNEL } from '#/lib/dm'
import { failed } from '#/lib/notice'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

export function SetupList({ left }: { left: SetupStep[] }) {
  const router = useRouter()
  const device = useDeviceSteps()
  // Never lit as the open page: these are things to do (two of them open Welcome).
  const row = cn(sidebarRow, useParts().panelLink, 'data-[status=active]:bg-transparent data-[status=active]:text-muted-foreground')
  const deviceRow = cn(row, 'w-[calc(100%-1rem)] text-left')
  if (left.length === 0 && device.steps.length === 0) return null

  const hide = async () => {
    device.hide() // on this device only
    if (left.length === 0) return
    try {
      await hideSetupList()
      toast('Hidden. Welcome is in Help, for later.')
    } catch (e) {
      failed(e)
    }
    void router.invalidate()
  }

  const rows: Record<SetupStep, React.ReactNode> = {
    notes: (
      <Link key="notes" to="/welcome" hash="notes" className={row}>
        <NotebookText className={sidebarIcon} />
        <span className="flex-1 truncate">Set up your notes</span>
      </Link>
    ),
    claude: (
      <Link key="claude" to="/settings" search={{ section: 'claude' }} className={row}>
        <Sparkles className={sidebarIcon} />
        <span className="flex-1 truncate">Sign in to Claude</span>
      </Link>
    ),
    dm: (
      <Link key="dm" to="/c/$channel" params={{ channel: DM_CHANNEL }} className={row}>
        <MessageCircle className={sidebarIcon} />
        <span className="flex-1 truncate">DM an agent</span>
      </Link>
    ),
    job: (
      <Link key="job" to="/welcome" hash="job" className={row}>
        <BriefcaseBusiness className={sidebarIcon} />
        <span className="flex-1 truncate">Add a first job</span>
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
    <div>
      <div className="flex items-center pr-2">
        <Link to="/welcome" className={cn(sectionTrigger, 'flex-1')}>
          Finish setting up
        </Link>
        <Button size="icon-sm" variant="ghost" className="mt-4 mb-0.5" title="Hide this" aria-label="Hide Finish setting up" onClick={() => void hide()}>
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
