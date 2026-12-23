// Making something by saying what you want (New agent, New job): what was said, and the box to say it in.
import { ArrowUp, Loader2 } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { useTouch } from '#/hooks/use-touch'
import { cn } from '#/lib/utils'

export type Said = { role: 'user' | 'assistant'; text: string }

export function Bubbles({ messages }: { messages: Said[] }) {
  return messages.map((m, i) => (
    <p
      key={i}
      className={cn('w-fit max-w-[85%] rounded-lg px-3 py-1.5 whitespace-pre-line [overflow-wrap:anywhere]', m.role === 'user' ? 'ml-auto bg-muted' : 'border bg-card')}
    >
      {m.text}
    </p>
  ))
}

export function Drafting() {
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Drafting…
    </p>
  )
}

/** Enter sends with a keyboard; on a phone it's a new line. */
export function MessageBox({
  value,
  onChange,
  onSend,
  busy,
  placeholder,
  rows = 2,
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  busy: boolean
  placeholder: string
  rows?: number
  autoFocus?: boolean
}) {
  const touch = useTouch()
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
            e.preventDefault()
            onSend()
          }
        }}
        rows={rows}
        maxLength={2000}
        autoFocus={autoFocus}
        aria-label="Message"
        placeholder={placeholder}
        className="field min-w-0 flex-1 px-3 py-2 text-base md:text-sm"
      />
      <Button type="submit" size="icon" aria-label="Send" disabled={busy || !value.trim()}>
        <ArrowUp />
      </Button>
    </form>
  )
}
