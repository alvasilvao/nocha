// The mark of Threads & DMs: a thread's ≈ (ThreadMark.tsx) and an agent's @, side by side. Wider than an icon's box: it's centred on
// it and drawn past its sides, which its margin leaves room for. Where the names must stay in line (the side panel), it has none.
import { forwardRef } from 'react'
import { createLucideIcon } from 'lucide-react'
import type { LucideProps } from 'lucide-react'
import { cn } from '#/lib/utils'

const Both = createLucideIcon('threads-dms-mark', [
  ['path', { d: 'M-6 10.6c.9-3 2.4-4.4 4.3-4.4 3 0 3.7 4.2 6.3 4.2 1.8 0 3.3-1.4 4.3-4.4', key: 'top' }],
  ['path', { d: 'M-6 18c.9-3 2.4-4.4 4.3-4.4 3 0 3.7 4.2 6.3 4.2 1.8 0 3.3-1.4 4.3-4.4', key: 'bottom' }],
  ['circle', { cx: '22', cy: '12', r: '3.2', key: 'at' }],
  ['path', { d: 'M25.2 8.8v4a2.4 2.4 0 0 0 4.8 0V12a8 8 0 1 0-3.2 6.4', key: 'round' }],
])

export const ThreadsDmsMark = forwardRef<SVGSVGElement, LucideProps>(({ className, ...props }, ref) => (
  <Both ref={ref} {...props} className={cn('mx-1.5 overflow-visible', className)} />
))
ThreadsDmsMark.displayName = 'ThreadsDmsMark'
