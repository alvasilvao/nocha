// The mark of Reminders: !, for what came due, beside a channel's ~ (ChannelIcon.tsx) and a note's : (NoteMark.tsx). It names the page and what's in it;
// setting one (Remind me), and the time one comes back, keep the clock. It has the text's colour, as the others do: red, it would read as an error.
import { createLucideIcon } from 'lucide-react'

export const ReminderMark = createLucideIcon('reminder-mark', [
  ['path', { d: 'M12 4.5v9.5', key: 'line' }],
  ['circle', { cx: '12', cy: '18.6', r: '0.9', fill: 'currentColor', key: 'dot' }],
])
