// The Select of a list too long to scroll through (OpenRouter's hundreds of models): the same button and
// rows, with a box to search in on top.
import { Check, ChevronDown } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import type { Select } from '#/components/ui/select'
import { useTouch } from '#/hooks/use-touch'
import { cn } from '#/lib/utils'

const text = (n: React.ReactNode) => (typeof n === 'string' ? n : '')

export function SearchSelect({ value, onChange, options, label, className, muted, disabled }: React.ComponentProps<typeof Select>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const touch = useTouch()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = options.filter((o) => {
    const of = `${text(o.label)} ${o.value}`.toLowerCase()
    return words.every((w) => of.includes(w))
  })

  const change = (o: boolean) => {
    setOpen(o)
    if (!o) return
    setQuery('')
    setAt(Math.max(0, options.findIndex((x) => x.value === value)))
  }
  const pick = (v: string) => {
    setOpen(false)
    if (v !== value) onChange(v)
  }
  const go = (i: number) => {
    const to = Math.min(Math.max(i, 0), found.length - 1)
    setAt(to)
    list.current?.children[to]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    // modal: in a dialog, the list couldn't be scrolled otherwise.
    <Popover open={open} onOpenChange={change} modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          disabled={disabled}
          className={cn(
            'inline-flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-2.5 text-sm font-medium tabular-nums outline-none',
            'transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent disabled:pointer-events-none disabled:opacity-50',
            muted && 'font-normal text-muted-foreground',
            className,
          )}
        >
          <span className="min-w-0 truncate">{options.find((o) => o.value === value)?.label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[max(18rem,var(--radix-popover-trigger-width))] max-w-(--radix-popover-content-available-width) flex-col p-1"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          // Not on a phone: its keyboard would cover the list before there's a look at it.
          if (!touch) box.current?.focus()
          list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' })
        }}
      >
        <input
          ref={box}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setAt(0)
            list.current?.scrollTo(0, 0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') go(at + 1)
            else if (e.key === 'ArrowUp') go(at - 1)
            else if (e.key === 'Enter') {
              if (found[at]) pick(found[at].value)
            } else return
            e.preventDefault()
          }}
          placeholder="Search"
          aria-label={`Search: ${label}`}
          aria-controls={`${id}-list`}
          aria-activedescendant={found[at] ? `${id}-${at}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="field mb-1 w-full shrink-0 px-3 py-1.5 text-sm"
        />
        <div ref={list} role="listbox" id={`${id}-list`} aria-label={label} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {found.map((o, i) => (
            <div
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              onClick={() => pick(o.value)}
              onPointerMove={() => i !== at && setAt(i)}
              className={cn('relative flex min-h-9 cursor-pointer items-center gap-3 rounded-md py-1.5 pr-3 pl-8 text-sm tabular-nums select-none', i === at && 'bg-accent text-accent-foreground', o.value === value && 'font-medium')}
            >
              {o.value === value && <Check className="absolute left-2.5 size-4 text-primary" />}
              <span className="min-w-0 break-words">{o.label}</span>
              {o.hint != null && <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{o.hint}</span>}
            </div>
          ))}
        </div>
        {!found.length && <p className="px-3 py-2 text-sm text-muted-foreground">Nothing found</p>}
      </PopoverContent>
    </Popover>
  )
}
