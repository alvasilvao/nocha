// A note's mark in a list: a colon, beside a channel's ~ (ChannelIcon.tsx) and a folder's / (FolderMark.tsx). A link to one shows it
// too (styles.css), and so does New in notes (All notes has two: AllNotesMark.tsx), but it's only a mark: a note is written [[name]]. What's done to a note (New note, Open its note) keeps its icon.
import { createLucideIcon } from 'lucide-react'

export const NoteMark = createLucideIcon('note-mark', [
  ['circle', { cx: '12', cy: '7.5', r: '0.9', fill: 'currentColor', key: 'top' }],
  ['circle', { cx: '12', cy: '16.5', r: '0.9', fill: 'currentColor', key: 'bottom' }],
])
