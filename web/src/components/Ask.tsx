// Nocha's own "are you sure" and "what name" boxes, in place of the browser's confirm() and prompt().
// askConfirm() and askText() open them from anywhere; AskHost, mounted once (__root.tsx), shows them.
import { useState, useSyncExternalStore } from 'react'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'

type Ask = {
  title: string
  body?: string
  /** The button that goes ahead. */
  action: string
  destructive?: boolean
  /** Set for askText: the box's first words. */
  value?: string
  done: (answer: string | null) => void
}

let ask: Ask | null = null
const listeners = new Set<() => void>()
const set = (next: Ask | null) => {
  ask = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const open = (a: Omit<Ask, 'done'>) =>
  new Promise<string | null>((done) => {
    ask?.done(null)
    set({ ...a, done })
  })

export const askConfirm = async (a: { title: string; body?: string; action: string; destructive?: boolean }) =>
  (await open(a)) !== null

/** The words typed, trimmed; null if closed or left empty. */
export const askText = async (a: { title: string; body?: string; action: string; value?: string }) =>
  (await open({ ...a, value: a.value ?? '' }))?.trim() || null

export function AskHost() {
  const a = useSyncExternalStore(subscribe, () => ask, () => null)
  const close = (answer: string | null) => {
    const current = ask
    set(null)
    current?.done(answer)
  }
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && close(null)}>
      <DialogContent
        variant="top"
        showCloseButton={false}
        className="max-h-[75dvh] gap-3 overflow-y-auto p-5 sm:max-w-sm"
        // The box to type in, else Cancel when going ahead loses something.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const el = e.currentTarget as HTMLElement
          const input = el.querySelector('input')
          if (input) input.select()
          else el.querySelector<HTMLElement>('[data-focus]')?.focus()
        }}
      >
        {a && <Box ask={a} onClose={close} />}
      </DialogContent>
    </Dialog>
  )
}

function Box({ ask: a, onClose }: { ask: Ask; onClose: (answer: string | null) => void }) {
  const typing = a.value !== undefined
  const [value, setValue] = useState(a.value ?? '')
  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault()
        if (!typing || value.trim()) onClose(value)
      }}
    >
      <DialogTitle className="text-[15px] leading-normal font-bold [overflow-wrap:anywhere]">{a.title}</DialogTitle>
      <DialogDescription className={a.body ? 'text-sm whitespace-pre-line text-muted-foreground' : 'sr-only'}>
        {a.body ?? a.title}
      </DialogDescription>
      {typing && (
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={a.title}
          className="h-11 w-full rounded-md border bg-transparent px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      )}
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-10" data-focus={a.destructive || undefined} onClick={() => onClose(null)}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={a.destructive ? 'destructive' : 'default'}
          className="h-10"
          data-focus={!a.destructive || undefined}
          disabled={typing && !value.trim()}
        >
          {a.action}
        </Button>
      </div>
    </form>
  )
}
