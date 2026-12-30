// A settings list to pick from, one row open at a time (Settings → AI and Voice): the look of
// Housekeeping's list.
import { Group } from '#/components/settings/parts'
import { ChevronRight } from 'lucide-react'
import { cn } from '#/lib/utils'

export function ChoiceList({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <Group title={title} list>
      {children}
    </Group>
  )
}

export function Choice({
  name,
  hint,
  inUse,
  status,
  problem,
  open,
  onToggle,
  children,
}: {
  name: string
  hint: string
  inUse: boolean
  /** Said when it's set up but not the one in use. */
  status?: string
  /** Why the one in use doesn't work, said in place of "In use". */
  problem?: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <span className={cn('size-2.5 shrink-0 rounded-full', inUse ? (problem ? 'bg-destructive' : 'bg-success') : 'bg-muted-foreground/25')} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
        {(inUse || status) && <span className={cn('shrink-0 text-xs', inUse ? cn('font-medium', problem && 'text-destructive') : 'text-muted-foreground')}>{inUse ? (problem ?? 'In use') : status}</span>}
        <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && <div className="space-y-3 px-3 pb-3 pl-8.5">{children}</div>}
    </li>
  )
}
