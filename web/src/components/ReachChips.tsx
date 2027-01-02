import { Globe, Plug } from 'lucide-react'
import type { Reach } from '#/lib/reach'
import { cn } from '#/lib/utils'

/** The web and the connectors a job may use, or an agent may give its jobs, at a glance. Nothing when it has none. */
export function ReachChips({ reach, whose }: { reach: Reach; whose: 'job' | 'agent' }) {
  if (!reach.web && !reach.connectors.length) return null
  const may = whose === 'job' ? 'It may use' : 'Its jobs may use'
  const chip = 'inline-flex items-center gap-1 rounded-full border px-1.5 text-xs text-muted-foreground [&_svg]:size-3'
  return (
    <span className="flex flex-wrap gap-1">
      {reach.web && (
        <span className={chip} title={`${may} the web`}>
          <Globe aria-hidden /> Web
        </span>
      )}
      {reach.connectors.map((c) => (
        <span key={c.id} className={cn(chip, !c.there && 'border-destructive/50 text-destructive')} title={c.there ? `${may} ${c.name}` : `${c.name} isn’t set up: Settings → Connectors`}>
          <Plug aria-hidden /> {c.name}
          {!c.there && ' (not set up)'}
        </span>
      ))}
    </span>
  )
}
