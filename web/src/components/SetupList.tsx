// Finish setting up: what a new install still needs, on top of the home list until it's done, folded to its
// heading if you like: what it needs to get started (server/setup.server.ts), then, once Superpower your notes is done, what's worth trying or
// adding, this device's own too (hooks/use-device-steps.ts), each with an ✕ that skips it. Each row opens the place that
// does it, or does it. What's done stays, ticked, until its part of the list is.
import { Link } from '@tanstack/react-router'
import { Bell, Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, Lightbulb, SkipForward, SquarePlus, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { skipSteps } from '#/components/LookAround'
import type { MenuAction } from '#/components/MessageMenu'
import { newSectionAction, useNewSection } from '#/components/PanelSections'
import { PageMenu, RowMenu } from '#/components/RowMenu'
import { SetupStepLink } from '#/components/SetupStepLink'
import { rowMenuLook, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import type { Setup, SetupStep } from '#/functions/welcome'
import { useDeviceSteps, useStepHere } from '#/hooks/use-device-steps'
import type { DeviceStep } from '#/hooks/use-device-steps'
import { LOOK_PARTS, WANT, isLookStep, isWantStep } from '#/lib/look-around'
import { FIRST, STEPS } from '#/lib/setup-steps'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

const DEVICE: Record<DeviceStep, { name: string; icon: LucideIcon }> = {
  home: { name: 'Add to your home screen', icon: SquarePlus },
  push: { name: 'Turn on notifications', icon: Bell },
}

export function SetupList({ left, done, did = [] }: Setup) {
  const device = useDeviceSteps()
  const here = useStepHere()
  const ui = useParts()
  const newSection = newSectionAction(useNewSection())
  // Lit while its page is open, as the panel's other rows.
  const row = cn(sidebarRow, ui.panelLink, rowMenuLook, 'mx-1.5 min-w-0 flex-1 px-2 text-left')
  const first = FIRST.filter((s) => left.includes(s))
  // These hold the list too, until each is done or skipped. Not shown before Superpower your notes is done: one thing at a time.
  const wantsYet = !left.includes('job')
  const want = WANT.filter((s) => wantsYet && left.includes(s) && here(s) && (isLookStep(s) || !device.later))
  const wants = want.length + (wantsYet ? device.steps.length : 0)
  if (first.length + wants === 0) return null
  // What Nocha needs comes first, so only that is counted until it's done.
  const count = first.length || wants

  const skipHere = (steps: DeviceStep[]) => ({ names: steps.map((s) => DEVICE[s].name), set: (skip: boolean) => device.skip(steps, skip) })
  const skipAll = () => void skipSteps(want, device.steps.length ? skipHere(device.steps) : undefined)
  // The menus' line (a right-click or a long-press on a row), and the ✕ at the row's end.
  const skipAction = (onSelect: () => void, label = 'Skip'): MenuAction => ({ label, icon: <SkipForward />, onSelect })
  const skipButton = (name: string, onClick: () => void) => (
    <Button size="icon-sm" variant="ghost" className="mr-1.5 -ml-1 shrink-0 text-muted-foreground max-md:size-10" title="Skip" aria-label={`Skip ${name}`} onClick={onClick}>
      <X />
    </Button>
  )
  const stepRow = (s: SetupStep) => {
    const { name, icon: Icon } = STEPS[s]
    const isDone = done.includes(s)
    const isNext = s === first[0]
    const skip = isWantStep(s) && !isDone ? () => void skipSteps([s]) : null
    const parts = isLookStep(s) && !isDone ? LOOK_PARTS[s] : []
    const ticked = parts.filter((p) => did.includes(p.id)).length
    return (
      <div key={s} className="flex items-center">
        <PageMenu title={name} actions={[...(s === 'section' ? [newSection] : []), ...(skip ? [skipAction(skip)] : [])]}>
          {(ref, menuOpen) => (
            <SetupStepLink ref={ref} data-menu={menuOpen ? '' : undefined} step={s} aria-current={isNext ? 'step' : undefined} className={cn(row, isDone && 'opacity-60 data-[status=active]:opacity-100', isNext && 'font-semibold text-sidebar-foreground')}>
              {isDone ? <Check className={sidebarIcon} /> : <Icon className={sidebarIcon} />}
              <span className="flex-1 truncate">
                {name}
                {isDone && <span className="sr-only"> (done)</span>}
              </span>
              {/* How far it is, once begun. */}
              {ticked > 0 && (
                <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                  {ticked}/{parts.length}
                </span>
              )}
              {isNext && <span className="rounded-full bg-sidebar-foreground/15 px-2 text-xs font-medium">Next</span>}
            </SetupStepLink>
          )}
        </PageMenu>
        {skip && skipButton(name, skip)}
      </div>
    )
  }
  // What this device still needs: a tap does it, or says how.
  const deviceRow = (s: DeviceStep) => {
    const { name, icon: Icon } = DEVICE[s]
    const skip = () => void skipSteps([], skipHere([s]))
    return (
      <div key={s} className="flex items-center">
        <RowMenu<HTMLButtonElement> model={{ title: name, actions: [{ label: name, icon: <Icon />, onSelect: device[s] }, skipAction(skip)], remind: null }}>
          {(ref, menuOpen) => (
            <button ref={ref} type="button" data-menu={menuOpen ? '' : undefined} className={row} disabled={device.busy} onClick={device[s]}>
              <Icon className={sidebarIcon} />
              <span className="flex-1 truncate">{name}</span>
            </button>
          )}
        </RowMenu>
        {skipButton(name, skip)}
      </div>
    )
  }
  const label = 'px-3.5 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground max-md:text-sm'

  return (
    // A card of its own: something to finish, not one more section of the list.
    <div className="mx-2 mt-3 mb-1 rounded-xl border border-sidebar-foreground/15 bg-[color-mix(in_oklch,var(--sidebar),white_7%)]">
      {/* The whole heading folds the list and opens it again: it's never gone while something is left. */}
      <h2 className="text-(length:--sidebar-size) font-semibold text-sidebar-foreground">
        <RowMenu<HTMLButtonElement>
          model={{
            title: 'Finish setting up',
            actions: [
              { label: device.folded ? 'Show the list' : 'Fold the list', icon: device.folded ? <ChevronsUpDown /> : <ChevronsDownUp />, onSelect: device.toggle },
              ...(wants > 0 ? [skipAction(skipAll, 'Skip all of “When you want”')] : []),
            ],
            remind: null,
          }}
        >
          {(ref, menuOpen) => (
            <button ref={ref} type="button" data-menu={menuOpen ? '' : undefined} className={cn(rowMenuLook, 'flex h-10 w-full items-center gap-2 rounded-xl px-3.5 text-left')} aria-expanded={!device.folded} onClick={device.toggle}>
              <span>Finish setting up</span>
              <Badge className={ui.headCount} aria-label={`${count} left`}>
                {count}
              </Badge>
              <ChevronDown className={cn('ml-auto size-4 opacity-60', device.folded && '-rotate-90')} />
            </button>
          )}
        </RowMenu>
      </h2>
      {!device.folded && (
        <>
          {/* What it's all for. Not a step, so never counted or ticked: it's there while the list is. */}
          <PageMenu title="Welcome">
            {(ref, menuOpen) => (
              <Link ref={ref} to="/settings/{-$section}" params={{ section: 'welcome' }} data-setup-welcome data-menu={menuOpen ? '' : undefined} className={row}>
                <Lightbulb className={sidebarIcon} />
                <span className="flex-1 truncate">Welcome</span>
              </Link>
            )}
          </PageMenu>
          {first.length > 0 && (
            <>
              <h3 className={label}>To get started</h3>
              {FIRST.filter((s) => left.includes(s) || done.includes(s)).map(stepRow)}
            </>
          )}
          {wants > 0 && (
            <>
              <div className="flex items-center justify-between pr-1.5">
                <h3 className={label}>When you want</h3>
                {wants > 1 && (
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground max-md:h-9" onClick={skipAll}>
                    Skip all
                  </Button>
                )}
              </div>
              {WANT.filter((s) => want.includes(s) || (done.includes(s) && here(s))).map(stepRow)}
              {device.steps.map(deviceRow)}
            </>
          )}
          <div className="h-1.5" />
        </>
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
