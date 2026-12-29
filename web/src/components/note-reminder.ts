// Setting a note's reminder, from its page or its row in the tree.
import { useRouter } from '@tanstack/react-router'
import { changeReminder } from '#/components/reminder-changes'
import { remindNote } from '#/functions/notes'

export function useRemindNote() {
  const router = useRouter()
  return async (id: string, dueAt: number | null) => {
    const set = async (at: number | null) => {
      const r = await remindNote({ data: { id, dueAt: at } })
      if (!r.ok) throw new Error(r.error)
      return r
    }
    await changeReminder(set, dueAt, () => router.invalidate())
  }
}
