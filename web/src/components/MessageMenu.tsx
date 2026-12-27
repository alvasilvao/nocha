// The message menu: what a long-press on a message opens on a phone (a sheet from the bottom),
// and a right-click at the pointer with a mouse. Both list the same things, built by
// MessageItem: a row of reactions, then the actions: first those for what was pressed (a link, an
// item, a selection) under its name, then the message's (Reply, To-do, Remind me, Copy, …).
// "Remind me" and "more reactions" are views of the sheet; the desktop menu opens the sheet for them.
import { Check, ChevronLeft, ChevronRight, SmilePlus } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { WithIcon } from '#/components/AgentIcon'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { DateField, TimeField } from '#/components/ui/date-time'
import { useTouch } from '#/hooks/use-touch'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { cn } from '#/lib/utils'
import { hm, ymd } from '#/lib/dates'

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅']
const MORE_REACTIONS = [
  '🙏', '🔥', '💯', '👏', '🙌', '💪', '😍', '🥳', '😮', '🤯', '🤔', '😅', '😢', '😡', '👎', '👌',
  '🤝', '⭐', '🏆', '🎯', '💡', '📌', '📖', '❓', '❗', '⚽', '🚴', '☕', '🍺', '😴', '🐐', '🫡',
]

export type MenuAction = {
  label: string
  icon?: React.ReactNode
  hint?: string // a second, quieter line (a link's domain, a reminder's time)
  onSelect: () => void
  destructive?: boolean
  /** Opens the reminder view instead of acting. */
  remind?: boolean
  /** A heading over this line and those after it in the same group (what was pressed: a link's
   *  domain, an item), and a line between groups. */
  group?: string
}

/** Where a group starts: its heading, and whether a line goes above it. */
function groupStart(actions: MenuAction[], i: number) {
  const g = actions[i].group
  if (i === 0) return g ? { heading: g, line: false } : null
  return g !== actions[i - 1].group ? { heading: g, line: true } : null
}

export type MenuModel = {
  /** Who and what, on top of the sheet. */
  title: string
  subtitle?: string
  /** The row of reactions on top; a menu without one (a draft) leaves both out. */
  reactions?: string[]
  onReact?: (emoji: string) => void
  actions: MenuAction[]
  /** Reminders: null when this message can't have one (a reply). */
  remind: { dueAt: number | null; set: (dueAt: number | null) => void } | null
}

export type MenuView = 'main' | 'emoji' | 'remind'

// ── Times ─────────────────────────────────────────────────────────────────────────────────────

const atTime = (d: Date, h: number, m = 0) => {
  const t = new Date(d)
  t.setHours(h, m, 0, 0)
  return t
}
const addDays = (d: Date, n: number) => {
  const t = new Date(d)
  t.setDate(t.getDate() + n)
  return t
}
const hhmm = (t: Date) => t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** "Today 15:30", "Tomorrow 08:00", "Mon 08:00", "3 Jan 08:00": when a reminder is due. */
export function whenLabel(t: number) {
  const d = new Date(t)
  const today = atTime(new Date(), 0)
  const days = Math.round((atTime(d, 0).getTime() - today.getTime()) / 86_400_000)
  if (days === 0) return `Today ${hhmm(d)}`
  if (days === 1) return `Tomorrow ${hhmm(d)}`
  if (days === -1) return `Yesterday ${hhmm(d)}`
  if (days > 1 && days < 7) return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${hhmm(d)}`
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hhmm(d)}`
}

/** The quick choices for "Remind me", from now. */
export function remindChoices(now = new Date()) {
  const inMin = (min: number) => {
    const t = new Date(now.getTime() + min * 60_000)
    t.setSeconds(0, 0)
    return t
  }
  const out: { label: string; at: Date }[] = [
    { label: 'In 1 hour', at: inMin(60) },
    { label: 'In 3 hours', at: inMin(180) },
  ]
  if (now.getHours() < 17) out.push({ label: 'This evening', at: atTime(now, 18) })
  out.push({ label: 'Tomorrow morning', at: atTime(addDays(now, 1), 8) })
  // Next Monday (a week from today if it's Monday), unless that's tomorrow.
  const toMonday = ((8 - now.getDay()) % 7) || 7
  if (toMonday > 1) out.push({ label: 'Next week', at: atTime(addDays(now, toMonday), 8) })
  return out
}

/** A Date as <input type="datetime-local"> wants it (local time). */
const localInput = (d: Date) => `${ymd(d)}T${hm(d)}`

// ── The sheet (phone; also the desktop's reminder and emoji views) ───────────────────────────

export function MessageSheet({
  model,
  open,
  view: initialView = 'main',
  onClose,
}: {
  model: MenuModel | null
  open: boolean
  view?: MenuView
  onClose: () => void
}) {
  const [view, setView] = useState<MenuView>(initialView)
  useEffect(() => {
    if (open) setView(initialView)
  }, [open, initialView])
  if (!model) return null
  const run = (f: () => void) => {
    onClose()
    // After the sheet has closed: a toast or a navigation shouldn't fight its animation.
    setTimeout(f, 0)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        // Phone: a sheet from the bottom, the thumb's reach. Wide: a small card in the middle.
        variant="sheet"
        showCloseButton={false}
        className="gap-0 p-0 max-md:pb-[env(safe-area-inset-bottom)] md:max-w-sm"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="px-4 pt-1 pb-2 md:pt-2">
          <DialogTitle className="truncate text-sm font-semibold"><WithIcon text={model.title} /></DialogTitle>
          <DialogDescription className={cn('truncate text-xs text-muted-foreground', !model.subtitle && 'sr-only')}>
            {model.subtitle || 'Message actions'}
          </DialogDescription>
        </div>

        {view === 'main' && (
          <>
            {model.onReact && <ReactionRow model={model} onPick={(e) => run(() => model.onReact?.(e))} onMore={() => setView('emoji')} />}
            <div className={cn('max-h-[60dvh] overflow-y-auto py-1', model.onReact && 'border-t')}>
              {model.actions.map((a, i) => {
                const start = groupStart(model.actions, i)
                return (
                  <Fragment key={i}>
                    {start && (
                      <div className={cn('px-4 pt-2 pb-1 text-xs font-semibold text-muted-foreground', start.line && 'mt-1 border-t')}>
                        <span className="block truncate">{start.heading}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => (a.remind ? setView('remind') : run(a.onSelect))}
                      className={cn(
                        'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-[16px] hover:bg-accent active:bg-accent md:min-h-10 md:text-sm',
                        a.destructive && 'text-destructive',
                      )}
                    >
                      <span className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-[18px]">{a.icon}</span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{a.label}</span>
                        {a.hint && <span className="truncate text-xs text-muted-foreground">{a.hint}</span>}
                      </span>
                      {a.remind && <ChevronRight className="size-4 text-muted-foreground" />}
                    </button>
                  </Fragment>
                )
              })}
            </div>
          </>
        )}

        {view === 'emoji' && (
          <div className="border-t">
            <BackRow label="Reactions" onBack={() => setView('main')} />
            <div className="grid grid-cols-8 gap-1 px-3 pb-3">
              {[...QUICK_REACTIONS, ...MORE_REACTIONS].map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => run(() => model.onReact?.(e))}
                  className={cn(
                    'grid aspect-square place-items-center rounded-lg text-2xl hover:bg-accent active:bg-accent',
                    model.reactions?.includes(e) && 'bg-primary/15 ring-1 ring-primary/40',
                  )}
                  aria-label={`React ${e}`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}

        {view === 'remind' && model.remind && <RemindView remind={model.remind} onBack={() => setView('main')} run={run} />}
      </DialogContent>
    </Dialog>
  )
}

function BackRow({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="flex h-11 w-full items-center gap-1 px-3 text-sm font-semibold text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" /> {label}
    </button>
  )
}

function ReactionRow({ model, onPick, onMore }: { model: MenuModel; onPick: (e: string) => void; onMore: () => void }) {
  return (
    <div className="flex items-center justify-between gap-1 px-3 pb-3">
      {QUICK_REACTIONS.map((e) => (
        <button
          key={e}
          type="button"
          onClick={() => onPick(e)}
          aria-label={`React ${e}`}
          aria-pressed={model.reactions?.includes(e)}
          className={cn(
            'grid size-11 place-items-center rounded-full bg-muted text-[22px] transition-transform active:scale-90 md:size-9 md:text-lg',
            model.reactions?.includes(e) && 'bg-primary/15 ring-1 ring-primary/50',
          )}
        >
          {e}
        </button>
      ))}
      <button
        type="button"
        onClick={onMore}
        aria-label="More reactions"
        className="grid size-11 place-items-center rounded-full bg-muted text-muted-foreground md:size-9"
      >
        <SmilePlus className="size-5" />
      </button>
    </div>
  )
}

function RemindView({
  remind,
  onBack,
  run,
}: {
  remind: NonNullable<MenuModel['remind']>
  onBack: () => void
  run: (f: () => void) => void
}) {
  const [custom, setCustom] = useState(() => localInput(atTime(addDays(new Date(), 1), 8)))
  const touch = useTouch()
  const [day = '', time = ''] = custom.split('T')
  const row = 'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-[16px] hover:bg-accent active:bg-accent md:min-h-10 md:text-sm'
  return (
    <div className="border-t pb-2">
      <BackRow label={remind.dueAt ? `Reminder: ${whenLabel(remind.dueAt)}` : 'Remind me'} onBack={onBack} />
      {remindChoices().map((c) => (
        <button key={c.label} type="button" className={row} onClick={() => run(() => remind.set(c.at.getTime()))}>
          <span className="flex-1">{c.label}</span>
          <span className="text-sm text-muted-foreground tabular-nums">{whenLabel(c.at.getTime())}</span>
        </button>
      ))}
      <form
        className="flex items-center gap-2 px-4 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          const t = new Date(custom).getTime()
          if (Number.isFinite(t)) run(() => remind.set(t))
        }}
      >
        {touch ? (
          <input
            type="datetime-local"
            value={custom}
            min={localInput(new Date())}
            onChange={(e) => setCustom(e.target.value)}
            aria-label="Pick a time"
            className="field h-10 min-w-0 flex-1 px-2 text-[16px]"
          />
        ) : (
          <>
            <DateField value={day} min={ymd(new Date())} onChange={(d) => setCustom(`${d}T${time}`)} label="Day" className="h-10 min-w-0 flex-1" />
            <TimeField value={time} onChange={(t) => setCustom(`${day}T${t}`)} label="Time" className="h-10 w-24" />
          </>
        )}
        <button type="submit" className="flex h-10 items-center gap-1 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground">
          <Check className="size-4" /> Set
        </button>
      </form>
      {remind.dueAt !== null && (
        <button type="button" className={cn(row, 'text-destructive')} onClick={() => run(() => remind.set(null))}>
          Cancel reminder
        </button>
      )}
    </div>
  )
}

/** A menu's actions as dropdown items: a group's heading over its first, a line between groups. */
export function MenuItems({ actions, onSelect }: { actions: MenuAction[]; onSelect: (a: MenuAction) => void }) {
  return actions.map((a, i) => {
    const start = groupStart(actions, i)
    return (
      <Fragment key={i}>
        {start?.line && <DropdownMenuSeparator />}
        {start?.heading && <DropdownMenuLabel className="max-w-72 truncate text-xs text-muted-foreground">{start.heading}</DropdownMenuLabel>}
        <DropdownMenuItem onSelect={() => onSelect(a)} variant={a.destructive ? 'destructive' : 'default'}>
          {a.icon}
          <span className="flex-1">{a.label}</span>
          {a.hint && <span className="ml-3 max-w-32 truncate text-xs text-muted-foreground">{a.hint}</span>}
        </DropdownMenuItem>
      </Fragment>
    )
  })
}

// ── At the pointer (right-click with a mouse) ─────────────────────────────────────────────────

/**
 * The menu at a point: the same reactions and actions. "Remind me" and more reactions open the
 * sheet at that view (onView).
 */
export function PointMenu({
  model,
  at,
  onClose,
  onView,
}: {
  model: MenuModel | null
  at: { x: number; y: number } | null
  onClose: () => void
  onView: (v: MenuView) => void
}) {
  if (!model || !at) return null
  return (
    <DropdownMenu open onOpenChange={(o) => !o && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: at.x, top: at.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-60"
        // Opened by the press: near an edge it's under the pointer, and letting go of that button isn't picking an item.
        onPointerUpCapture={(e) => (e.button === 2 || e.ctrlKey) && e.stopPropagation()}
      >
        {model.onReact && (
          <>
            <div className="flex items-center gap-0.5 px-1 py-1">
              {QUICK_REACTIONS.map((e) => (
                <DropdownMenuItem
                  key={e}
                  onSelect={() => model.onReact?.(e)}
                  aria-label={`React ${e}`}
                  className={cn('size-8 justify-center p-0 text-lg', model.reactions?.includes(e) && 'bg-primary/15')}
                >
                  {e}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => onView('emoji')} aria-label="More reactions" className="size-8 justify-center p-0">
                <SmilePlus />
              </DropdownMenuItem>
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        <MenuItems actions={model.actions} onSelect={(a) => (a.remind ? onView('remind') : a.onSelect())} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
