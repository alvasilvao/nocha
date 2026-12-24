import { AlarmClock } from 'lucide-react'
import { whenLabel } from '#/components/MessageMenu'
import type { Message } from '#/functions/messages'
import { cn } from '#/lib/utils'

/** ⏰ next to the time: when it comes back, or "Reminder" once it has. Opens the reminder choices. */
export function ReminderBadge({ reminder, onOpen }: { reminder: NonNullable<Message['reminder']>; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'inline-flex items-center gap-1 self-center rounded-md text-xs',
        reminder.due ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
      title={reminder.due ? 'You asked to be reminded of this' : 'Change the reminder'}
    >
      <AlarmClock className="size-3.5" />
      {reminder.due ? 'Reminder' : whenLabel(reminder.dueAt)}
    </button>
  )
}
