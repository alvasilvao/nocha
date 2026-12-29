// "Remind me", on a post, a note or a saved link: what's said when one is set or cancelled, and its Undo.
import { toast } from 'sonner'
import { whenLabel } from '#/components/MessageMenu'
import { failed } from '#/lib/notice'

/** Saves it (null: none). `was`: when the one before it was due, if there was one. */
type SetReminder = (dueAt: number | null) => Promise<{ was: number | null }>

/** Sets or cancels a reminder. Whether it went. */
export async function changeReminder(set: SetReminder, dueAt: number | null, refresh: () => unknown): Promise<boolean> {
  let was: number | null
  try {
    was = (await set(dueAt)).was
  } catch (e) {
    failed(e)
    return false
  }
  await refresh()
  // One that already came due can't be set again.
  const canUndo = was === null ? dueAt !== null : was > Date.now()
  toast(dueAt === null ? 'Reminder cancelled' : `Reminder set for ${whenLabel(dueAt).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`, {
    icon: '⏰',
    action: canUndo
      ? {
          label: 'Undo',
          onClick: () =>
            void set(was)
              .catch((e: unknown) => failed(e))
              .then(refresh),
        }
      : undefined,
  })
  return true
}
