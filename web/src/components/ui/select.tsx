// The app's dropdown: a quiet button showing the choice, and a list in the app's own colours (the
// same card as the message menu), with a tick on the current choice. The list opens under the button
// (over it where there's no room) and stays put, scrolled to the current choice. Not Radix's own way,
// over the button: with a height limit, that one jumps across the page at the first scroll.
// Values are strings; '' is allowed here (Radix keeps '' for "nothing chosen", so it's swapped).
import { Check, ChevronDown } from 'lucide-react'
import { Select as S } from 'radix-ui'
import { cn } from '#/lib/utils'

export type SelectOption = {
  value: string
  label: React.ReactNode
  /** Quieter text on the option's right, in the list only (a length, a note). */
  hint?: React.ReactNode
}

const EMPTY = '\u0000'
const toRadix = (v: string) => (v === '' ? EMPTY : v)
const fromRadix = (v: string) => (v === EMPTY ? '' : v)

export function Select({
  value,
  onChange,
  options,
  label,
  className,
  muted,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  options: SelectOption[]
  /** What it's for, for screen readers. */
  label: string
  className?: string
  /** The shown choice in grey: one that means "nothing" (No end, All day). */
  muted?: boolean
  disabled?: boolean
}) {
  return (
    <S.Root value={toRadix(value)} onValueChange={(v) => onChange(fromRadix(v))} disabled={disabled}>
      <S.Trigger
        aria-label={label}
        className={cn(
          'inline-flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-2.5 text-sm font-medium tabular-nums outline-none',
          'transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent disabled:pointer-events-none disabled:opacity-50',
          muted && 'font-normal text-muted-foreground',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <S.Value />
        </span>
        <S.Icon asChild>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className={cn(
            'relative z-50 max-h-[min(22rem,var(--radix-select-content-available-height))] max-w-(--radix-select-content-available-width) min-w-[max(9rem,var(--radix-select-trigger-width))] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          )}
        >
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={toRadix(o.value)}
                className={cn(
                  'relative flex min-h-9 cursor-pointer items-center gap-3 rounded-md py-1.5 pr-3 pl-8 text-sm tabular-nums outline-none select-none',
                  'data-highlighted:bg-accent data-highlighted:text-accent-foreground data-[state=checked]:font-medium',
                )}
              >
                <S.ItemIndicator className="absolute left-2.5 inline-flex">
                  <Check className="size-4 text-primary" />
                </S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint != null && <span className="ml-auto pl-2 text-xs text-muted-foreground">{o.hint}</span>}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  )
}
