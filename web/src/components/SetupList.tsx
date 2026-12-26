// Finish setting up: what a new install still needs, on top of the home list until it's done, folded to its
// heading if you like (server/setup.server.ts), then what this device needs (hooks/use-device-steps.ts). Each row opens the place that
// does it, or does it. What's done stays, ticked, until its part of the list is.
import { Link } from '@tanstack/react-router'
import { Bell, Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, Clock, Lightbulb, SkipForward, SquarePlus } from 'lucide-react'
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
import { useDeviceSteps } from '#/hooks/use-device-steps'
import { LOOK, LOOK_PARTS, isLookStep } from '#/lib/look-around'
import type { LookStep } from '#/lib/look-around'
import { FIRST, LATER, STEPS, nextStep } from '#/lib/setup-steps'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

export function SetupList({ left, done, did = [] }: Setup) {
  const device = useDeviceSteps()
  const ui = useParts()
  const newSection = newSectionAction(useNewSection())
  // Lit while its page is open, as the panel's other rows.
  const row = cn(sidebarRow, ui.panelLink, rowMenuLook, 'mx-1.5 px-2')
  const deviceRow = cn(row, 'w-[calc(100%-0.75rem)] text-left')
  // The optional steps hold the list too, until they're done or I say they'll wait.
  const musts = FIRST.filter((s) => left.includes(s)).length
  const optional = device.later ? 0 : LATER.filter((s) => left.includes(s)).length + device.steps.length
  const look = LOOK.filter((s) => left.includes(s))
  const count = musts + look.length + optional
  if (count === 0) return null

  // The menus' lines (a right-click or a long-press on a row).
  const skip = (steps: LookStep[], label: string): MenuAction => ({ label, icon: <SkipForward />, onSelect: () => void skipSteps(steps) })
  const putOff: MenuAction = { label: 'I’ll do the optional ones later', icon: <Clock />, onSelect: device.putOff }
  const next = nextStep(left)
  const show = (names: SetupStep[]) =>
    names
      .filter((s) => left.includes(s) || done.includes(s))
      .map((s) => {
        const { name, icon: Icon } = STEPS[s]
        const isDone = done.includes(s)
        const isNext = s === next
        const step = (ref: React.RefObject<HTMLElement | null>, menuOpen: boolean) => (
          <SetupStepLink ref={ref} data-menu={menuOpen ? '' : undefined} step={s} aria-current={isNext ? 'step' : undefined} className={cn(row, 'min-w-0 flex-1 text-left', isDone && 'opacity-60 data-[status=active]:opacity-100', isNext && 'font-semibold text-sidebar-foreground')}>
            {isDone ? <Check className={sidebarIcon} /> : <Icon className={sidebarIcon} />}
            <span className="flex-1 truncate">
              {name}
              {isDone && <span className="sr-only"> (done)</span>}
            </span>
            {/* How far it is, once begun. */}
            {isLookStep(s) && !isDone && LOOK_PARTS[s].some((p) => did.includes(p.id)) ? (
              <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                {LOOK_PARTS[s].filter((p) => did.includes(p.id)).length}/{LOOK_PARTS[s].length}
              </span>
            ) : (
              isNext && <span className="rounded-full bg-sidebar-foreground/15 px-2 text-xs font-medium">Next</span>
            )}
          </SetupStepLink>
        )
        const actions = isLookStep(s) && !isDone ? [skip([s], 'Skip')] : []
        return (
          <div key={s} className="flex items-center">
            {/* Make a section is a button: no page of its own to open. */}
            {s === 'section' ? (
              <RowMenu<HTMLElement> model={{ title: name, actions: [newSection, ...actions], remind: null }}>{step}</RowMenu>
            ) : (
              <PageMenu title={name} actions={actions}>
                {step}
              </PageMenu>
            )}
            {isLookStep(s) && !isDone && (
              <Button size="sm" variant="ghost" className={cn(quiet, 'mr-1.5 shrink-0')} aria-label={`Skip ${name}`} onClick={() => void skipSteps([s])}>
                Skip
              </Button>
            )}
          </div>
        )
      })
  const quiet = 'h-7 px-2 text-xs text-muted-foreground max-md:h-9'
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
              ...(look.length > 0 ? [skip(look, 'Skip Look around')] : []),
              ...(optional > 0 ? [putOff] : []),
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
          <PageMenu title="What you can do with Nocha">
            {(ref, menuOpen) => (
              <Link ref={ref} to="/settings/{-$section}" params={{ section: 'welcome' }} data-menu={menuOpen ? '' : undefined} className={row}>
                <Lightbulb className={sidebarIcon} />
                <span className="flex-1 truncate">What you can do with Nocha</span>
              </Link>
            )}
          </PageMenu>
          {musts > 0 && (
            <>
              <h3 className={label}>To get started</h3>
              {show(FIRST)}
            </>
          )}
          {look.length > 0 && (
            <>
              <div className="flex items-center justify-between pr-1.5">
                <h3 className={label}>Look around</h3>
                {look.length > 1 && (
                  <Button size="sm" variant="ghost" className={quiet} onClick={() => void skipSteps(look)}>
                    Skip all
                  </Button>
                )}
              </div>
              {show(LOOK)}
            </>
          )}
          {optional > 0 && (
            <>
              <h3 className={label}>Optional</h3>
              {show(LATER)}
            </>
          )}
          {/* What this device still needs: a tap does it, or says how. */}
          {!device.later && device.steps.includes('home') && (
            <RowMenu<HTMLButtonElement> model={{ title: 'Add to your home screen', actions: [{ label: 'Add to your home screen', icon: <SquarePlus />, onSelect: device.home }, putOff], remind: null }}>
              {(ref, menuOpen) => (
                <button ref={ref} type="button" data-menu={menuOpen ? '' : undefined} className={deviceRow} disabled={device.busy} onClick={device.home}>
                  <SquarePlus className={sidebarIcon} />
                  <span className="flex-1 truncate">Add to your home screen</span>
                </button>
              )}
            </RowMenu>
          )}
          {!device.later && device.steps.includes('push') && (
            <RowMenu<HTMLButtonElement> model={{ title: 'Turn on notifications', actions: [{ label: 'Turn on notifications', icon: <Bell />, onSelect: device.push }, putOff], remind: null }}>
              {(ref, menuOpen) => (
                <button ref={ref} type="button" data-menu={menuOpen ? '' : undefined} className={deviceRow} disabled={device.busy} onClick={device.push}>
                  <Bell className={sidebarIcon} />
                  <span className="flex-1 truncate">Turn on notifications</span>
                </button>
              )}
            </RowMenu>
          )}
          {optional > 0 && (
            <div className="px-3.5 pt-1">
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" onClick={device.putOff}>
                I’ll do these later
              </Button>
            </div>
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
