// The mark of All notes: two of a note's : (NoteMark.tsx), as it's every one. Closer across than down, so it reads as :: and not as a square.
import { createLucideIcon } from 'lucide-react'

export const AllNotesMark = createLucideIcon('all-notes-mark', [
  ['circle', { cx: '8.75', cy: '7.5', r: '0.9', fill: 'currentColor', key: 'top' }],
  ['circle', { cx: '8.75', cy: '16.5', r: '0.9', fill: 'currentColor', key: 'bottom' }],
  ['circle', { cx: '15.25', cy: '7.5', r: '0.9', fill: 'currentColor', key: 'top-2' }],
  ['circle', { cx: '15.25', cy: '16.5', r: '0.9', fill: 'currentColor', key: 'bottom-2' }],
])
