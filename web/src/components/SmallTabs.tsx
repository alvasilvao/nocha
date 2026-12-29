import { cn } from '#/lib/utils'

/** A few choices in a row, small, one of them on: Recent's lists, a folder's order. `label`: what they choose, for a screen reader. */
export function SmallTabs<T extends string>({ label, tabs, value, onPick, className }: { label: string; tabs: Record<T, React.ReactNode>; value: T; onPick: (t: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('flex gap-0.5 text-xs', className)}>
      {(Object.keys(tabs) as T[]).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={t === value}
          onClick={() => onPick(t)}
          className={cn(
            'flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground max-md:h-9 max-md:px-2.5 max-md:text-sm',
            t === value && 'bg-accent font-semibold text-foreground',
          )}
        >
          {tabs[t]}
        </button>
      ))}
    </div>
  )
}
