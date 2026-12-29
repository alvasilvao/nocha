// A thread's mark: two of a channel's ~ (ChannelIcon.tsx), as it's a conversation in one. It names threads (Search, Threads & DMs' filter, a thread's own header; that page's own is ThreadsDmsMark.tsx);
// what's done to one (Reply in thread, Open thread) keeps its speech bubble.
import { createLucideIcon } from 'lucide-react'

export const ThreadMark = createLucideIcon('thread-mark', [
  ['path', { d: 'M3.5 10.4c1-3.4 2.7-5 4.9-5 3.4 0 4.2 4.8 7.2 4.8 2.1 0 3.8-1.6 4.9-5', key: 'top' }],
  ['path', { d: 'M3.5 18.8c1-3.4 2.7-5 4.9-5 3.4 0 4.2 4.8 7.2 4.8 2.1 0 3.8-1.6 4.9-5', key: 'bottom' }],
])
