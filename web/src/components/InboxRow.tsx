// A row of the pages that list what's waiting and what was: Reminders, Catch up, New in notes, and Threads & DMs. The same
// parts for all, so they look the same: what's new has a dot before it and dark, bold text
// (the style's unread parts, as everywhere), what's read is dimmed and stays.
import { CheckCheck, CircleDot } from 'lucide-react'
import type { MenuAction } from '#/components/MessageMenu'
import { heldRow } from '#/components/RowMenu'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** The row's link. */
export const inboxRow = cn(heldRow, 'flex min-h-[4.25rem] items-start gap-3 px-4 py-3 transition-colors hover:bg-accent/50 aria-[current]:bg-muted')

/** Its icon's size and place, for an IconTile of size sm. */
export const inboxIcon = 'mt-0.5 size-8'

/** What's in the link. `dim`: grey though it's new (a to-do done since). */
export function InboxRowBody({ icon, title, text, meta, time, isNew, dim = false }: { icon: React.ReactNode; title: React.ReactNode; text?: React.ReactNode; meta?: React.ReactNode; time: string; isNew: boolean; dim?: boolean }) {
  const ui = useParts()
  return (
    <>
      {/* In the row's left margin, level with the icon: found by looking down the edge, however wide the row. The row's box is relative. */}
      {isNew && <span role="img" aria-label="New" className={cn(ui.unreadDot, 'absolute top-[25px] left-[3px] size-2.5')} />}
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('line-clamp-2 leading-snug', isNew && ui.unreadTitle, (dim || !isNew) && 'text-muted-foreground')}>{title}</span>
        {text && <span className={cn('truncate text-sm', isNew && !dim ? ui.unreadText : 'text-muted-foreground')}>{text}</span>}
        {meta && <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">{meta}</span>}
      </span>
      <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{time}</span>
    </>
  )
}

/** Marks the row read, or unread again. Beside the link, not in it: it doesn't open it. */
export function InboxRowMark({ isNew, onMark }: { isNew: boolean; onMark: (read: boolean) => void }) {
  const label = isNew ? 'Mark read' : 'Mark unread'
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} className="absolute right-2 bottom-1 text-muted-foreground" onClick={() => onMark(isNew)}>
      {isNew ? <CheckCheck /> : <CircleDot />}
    </Button>
  )
}

/** The same, in the row's menu. */
export const markAction = (isNew: boolean, onMark: (read: boolean) => void): MenuAction =>
  isNew ? { label: 'Mark read', icon: <CheckCheck />, onSelect: () => onMark(true) } : { label: 'Mark unread', icon: <CircleDot />, onSelect: () => onMark(false) }

/** The page's Mark all read, in its header. */
export const InboxMarkAll = ({ onClick }: { onClick: () => void }) => (
  <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={onClick}>
    <CheckCheck /> Mark all read
  </Button>
)
