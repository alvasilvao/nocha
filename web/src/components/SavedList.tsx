import { ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import type { SavedItem } from '#/functions/saved'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, useOutbox } from '#/lib/outbox'

/** What ticking needs of an item: a row of the list, or the link of an article being read. */
export type Tickable = Pick<SavedItem, 'id' | 'kind' | 'done'>

/**
 * Ticks an item off (or back on), with Undo in a toast. Shared by To-do and Read later. Through the
 * outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back (useDoneNow shows it).
 */
export function useSetDone() {
  const run = async (item: Tickable, done: boolean, undoable = true) => {
    let r: 'sent' | 'queued'
    try {
      r = await enqueue({ kind: 'later-done', savedId: item.id, done })
    } catch (e) {
      failed(e, "Couldn't update the list")
      return
    }
    if (r === 'queued') return savedOffline(done ? 'Marked read on this device' : 'Back on Read later on this device')
    if (!undoable) return
    const what = item.kind === 'todo' ? (done ? 'Done' : 'Back on To-do') : done ? 'Marked read' : 'Back on Read later'
    toast(what, {
      icon: item.kind === 'todo' ? '✅' : '📖',
      action: { label: 'Undo', onClick: () => run(item, !done, false) },
    })
  }
  return run
}

/** Whether each item is done, counting changes still waiting to be sent (the last one for it wins). */
export function useDoneNow() {
  const queued = useOutbox()
  return (item: Tickable) => {
    let d = item.done
    for (const o of queued) if (o.kind === 'later-done' && o.savedId === item.id && !o.failed) d = o.done
    return d
  }
}

/** The finished items, folded away under the open ones. With a count, it's shown (none at 0). */
export function DoneSection({ label, count, children }: { label: string; count?: number; children: React.ReactNode }) {
  if (count === 0) return null
  return (
    <Collapsible className="mt-6 border-t">
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
        {label}
        {count !== undefined && <span className="tabular-nums">({count})</span>}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
