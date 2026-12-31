// The same /: as a project reference in a note or message.
import { createLucideIcon } from 'lucide-react'

export const ProjectMark = createLucideIcon('project-mark', [
  ['path', { d: 'M12 4.5 5 19.5', key: 'slash' }],
  ['circle', { cx: '17', cy: '8', r: '1', fill: 'currentColor', key: 'top' }],
  ['circle', { cx: '17', cy: '16', r: '1', fill: 'currentColor', key: 'bottom' }],
])
