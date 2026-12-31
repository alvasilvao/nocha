// Reminders use the To-do ring with an exclamation mark. Scheduling and reminder times keep the clock.
import { createLucideIcon } from 'lucide-react'

export const ReminderMark = createLucideIcon('reminder-mark', [
  ['circle', { cx: '12', cy: '12', r: '7.5', key: 'ring' }],
  ['path', { d: 'M12 8.5v4', key: 'line' }],
  ['path', { d: 'M12 15.5h.01', key: 'dot' }],
])
