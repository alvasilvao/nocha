// A row that opens onto the steps for one way of doing something, so a page shows only the one asked for.
import type { ReactNode } from 'react'

export function HowTo({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer px-3 py-2.5 font-medium">{title}</summary>
      <div className="space-y-3 px-3 pb-3">{children}</div>
    </details>
  )
}
