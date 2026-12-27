// What comes of a job, folded until you ask for it: on Superpower your notes (components/StarterDay.tsx).
import { ChevronRight } from 'lucide-react'
import { IconTile } from '#/components/IconTile'
import { JOB_EXAMPLES } from '#/lib/job-examples'
import type { StarterPart } from '#/functions/starter'
import { cn } from '#/lib/utils'

/** Nothing for a job with no example. */
export function JobExample({ part, label }: { part: StarterPart; label: string }) {
  const example = JOB_EXAMPLES[part]
  if (!example) return null
  return (
    <details className="group/example">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 py-1 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform group-open/example:rotate-90" /> {label}
      </summary>
      <div className="mt-2 space-y-3 rounded-xl border bg-card p-3">
        <p className="flex justify-between text-xs text-muted-foreground">
          <span>{example.where}</span>
          <span>Made-up example</span>
        </p>
        {example.entries.map((m, i) => (
          <div key={i} className={cn('flex gap-2', m.reply && 'ml-6')}>
            <IconTile icon={m.icon} size="sm" />
            <div className="min-w-0 flex-1">
              <p>
                <span className="font-semibold">{m.who}</span> <span className="text-xs text-muted-foreground">{m.when}</span>
              </p>
              <div className="md" dangerouslySetInnerHTML={{ __html: m.html }} />
            </div>
          </div>
        ))}
      </div>
    </details>
  )
}
