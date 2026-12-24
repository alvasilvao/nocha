// Setting a note's reminder, from its page or its row in the tree.
import { useRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import { whenLabel } from '#/components/MessageMenu'
import { remindNote } from '#/functions/notes'

export function useRemindNote() {
  const router = useRouter()
  return async (id: string, dueAt: number | null) => {
    const r = await remindNote({ data: { id, dueAt } }).catch(() => ({ ok: false as const, error: 'Couldn’t set the reminder' }))
    if (!r.ok) return void toast.error(r.error)
    await router.invalidate()
    toast(dueAt === null ? 'Reminder cancelled' : `I'll remind you ${whenLabel(dueAt).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`, {
      icon: '⏰',
    })
  }
}
