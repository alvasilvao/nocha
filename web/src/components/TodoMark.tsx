// The mark of To-do: ○, what's still to do, beside a channel's ~ (ChannelIcon.tsx) and a note's : (NoteMark.tsx). It names the page and,
// in Reminders, a to-do; what's done to one (Add to To-do) keeps its icon.
import { createLucideIcon } from 'lucide-react'

export const TodoMark = createLucideIcon('todo-mark', [['circle', { cx: '12', cy: '12', r: '7.5', key: 'ring' }]])
