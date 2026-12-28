// A row of the pages that list what's waiting and what was: Reminders, Catch up, and Threads & DMs. The same
// parts for all three, so they look the same: what's new is bold with a dot, what's read is dimmed and stays.
import { CheckCheck, CircleDot } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'

/** The row's link. */
export const inboxRow = 'flex min-h-[4.25rem] items-start gap-3 px-4 py-3 transition-colors hover:bg-accent/50 aria-[current]:bg-muted'

/** Its icon's size and place, for an IconTile of size sm. */
export const inboxIcon = 'mt-0.5 size-8'

/** What's in the link. `dim`: grey though it's new (a to-do done since). */
export function InboxRowBody({ icon, title, text, meta, time, isNew, dim = false }: { icon: React.ReactNode; title: React.ReactNode; text?: React.ReactNode; meta?: React.ReactNode; time: string; isNew: boolean; dim?: boolean }) {
  return (
    <>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('line-clamp-2 leading-snug', isNew && 'font-semibold', (dim || !isNew) && 'text-muted-foreground')}>{title}</span>
        {text && <span className="truncate text-sm text-muted-foreground">{text}</span>}
        {meta && <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">{meta}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-muted-foreground tabular-nums">
        {isNew && <span aria-label="New" className="size-2 rounded-full bg-unread" />}
        {time}
      </span>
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

/** The page's Mark all read, in its header. */
export const InboxMarkAll = ({ onClick }: { onClick: () => void }) => (
  <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={onClick}>
    <CheckCheck /> Mark all read
  </Button>
)
