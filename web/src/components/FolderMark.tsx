// A folder's mark: /, as it's written in a text (lib/place-links.ts), beside a channel's ~ (ChannelIcon.tsx). A page (All notes: AllNotesMark.tsx) and
// what's done to a folder (New folder) keep their icons.
import { createLucideIcon } from 'lucide-react'

export const FolderMark = createLucideIcon('slash-mark', [['path', { d: 'M15.5 4.5 8.5 19.5', key: 'slash' }]])
