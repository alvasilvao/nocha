import { useRouter } from '@tanstack/react-router'
import { ArrowUp, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { createAgent, draftNewAgent } from '#/functions/agents'
import type { AgentDraft, DraftMessage } from '#/functions/agents'
import { useTouch } from '#/hooks/use-touch'
import { cn } from '#/lib/utils'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** New agent, by saying what you want: each message gets a whole agent drafted (every field, with no
 *  tools), shown with what it may do; say what to change, or Make it. Nothing is made before that. */
export function NewAgentDialog({ open, onClose, onByHand }: { open: boolean; onClose: () => void; onByHand: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent variant="top" className="flex max-h-[75dvh] flex-col gap-3 p-4 sm:max-w-md">
        <Chat onClose={onClose} onByHand={onByHand} />
      </DialogContent>
    </Dialog>
  )
}

function Chat({ onClose, onByHand }: { onClose: () => void; onByHand: () => void }) {
  const router = useRouter()
  const touch = useTouch()
  const [messages, setMessages] = useState<DraftMessage[]>([])
  const [draft, setDraft] = useState<AgentDraft | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'drafting' | 'making' | null>(null)
  const end = useRef<HTMLDivElement>(null)
  // Closed while a draft is on its way: its answer is dropped.
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [messages, draft, busy])

  const send = async () => {
    const said = text.trim()
    if (!said || busy) return
    const next: DraftMessage[] = [...messages, { role: 'user', text: said }]
    setMessages(next)
    setText('')
    setBusy('drafting')
    try {
      const d = await draftNewAgent({ data: { messages: next, draft } })
      if (gone.current) return
      setDraft(d)
      setMessages([...next, { role: 'assistant', text: d.reply }])
    } catch (e) {
      if (gone.current) return
      // Back in the box, to send again.
      setMessages(messages)
      setText(said)
      toast.error(errorText(e))
    } finally {
      if (!gone.current) setBusy(null)
    }
  }

  const make = async () => {
    if (!draft) return
    setBusy('making')
    try {
      const { label, icon, about, soul, limits } = draft
      await createAgent({ data: { label, icon: icon || '🤖', about, soul, limits } })
      toast(`Made ${label}: give it a job`)
      onClose()
      await router.invalidate()
    } catch (e) {
      toast.error(errorText(e))
      setBusy(null)
    }
  }

  return (
    <>
      <DialogTitle>New agent</DialogTitle>
      <DialogDescription className={messages.length ? 'sr-only' : undefined}>
        Who should it be, and what should it help with? You’ll see it before it’s made.
      </DialogDescription>
      {messages.length > 0 && (
        <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain text-sm" aria-live="polite">
          {messages.map((m, i) => (
            <p
              key={i}
              className={cn('w-fit max-w-[85%] rounded-lg px-3 py-1.5 whitespace-pre-line [overflow-wrap:anywhere]', m.role === 'user' ? 'ml-auto bg-muted' : 'border bg-card')}
            >
              {m.text}
            </p>
          ))}
          {draft && (
            <div className="space-y-2 rounded-xl border bg-card p-3">
              <div className="flex items-start gap-3">
                <IconTile icon={draft.icon || '🤖'} seed={draft.label} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{draft.label}</h3>
                  <p className="text-muted-foreground">{draft.about}</p>
                </div>
              </div>
              <ul className="space-y-0.5 text-xs">
                {draft.access.map((x) => (
                  <li key={x.text} className={cn(x.wide && 'text-amber-700 dark:text-amber-400')}>
                    {x.wide ? '⚠️ ' : '· '}
                    {x.text}
                  </li>
                ))}
              </ul>
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">Who it is</summary>
                <p className="mt-1 whitespace-pre-line">{draft.soul}</p>
              </details>
              <Button size="sm" onClick={make} disabled={!!busy || !draft.label.trim()}>
                {busy === 'making' && <Loader2 className="animate-spin" />} Make it
              </Button>
            </div>
          )}
          {busy === 'drafting' && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Drafting…
            </p>
          )}
          <div ref={end} />
        </div>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends with a keyboard; on a phone it's a new line.
            if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
          rows={messages.length ? 2 : 3}
          maxLength={2000}
          autoFocus
          aria-label="Message"
          placeholder={draft ? 'Anything to change?' : 'A running coach who plans my week from my training notes and keeps me honest.'}
          className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:text-sm"
        />
        <Button type="submit" size="icon" aria-label="Send" disabled={!!busy || !text.trim()}>
          <ArrowUp />
        </Button>
      </form>
      {messages.length === 0 && (
        <button type="button" onClick={onByHand} className="w-fit text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Fill in the fields myself
        </button>
      )}
    </>
  )
}
