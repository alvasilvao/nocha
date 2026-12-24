// A row that opens onto the steps for one way of doing something, so a page shows only the one asked for.
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

export function HowTo({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/how">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-3 py-2 font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/how:rotate-90" />
      </summary>
      <div className="space-y-3 px-3 pb-3">{children}</div>
    </details>
  )
}
