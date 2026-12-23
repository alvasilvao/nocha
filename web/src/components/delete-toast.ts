// The toast after a note or folder went to the trash (no "are you sure" first): Undo puts it back.
// Later, the Trash page does (routes/trash.tsx).
import { toast } from 'sonner'
import { restoreFromTrash } from '#/functions/notes'
import { errorText } from '#/lib/errors'

/** `undo`: what the delete returned. `restored`: shows it again (reload, reopen). */
export function toastDeleted(message: string, undo: string | undefined, restored: () => unknown) {
  toast(message, {
    icon: '🗑️',
    // Longer than most: it's the only way back from here.
    duration: 10_000,
    action: undo
      ? {
          label: 'Undo',
          onClick: () =>
            void restoreFromTrash({ data: undo }).then(
              (r) => (r.ok ? restored() : toast.error(r.error)),
              (e) => toast.error(`Couldn’t undo: ${errorText(e)}`),
            ),
        }
      : undefined,
  })
}
