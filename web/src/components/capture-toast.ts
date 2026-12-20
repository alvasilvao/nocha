// The toast after words were added to today’s note or To-do (spoken or typed, CaptureButton):
// what was added, Open, and Undo while the line is still as written.
import { toast } from 'sonner'
import { undoCapture } from '#/functions/voice'

/** What saveCapture answers: the note it went to and, if it can be undone, the line written. */
export type Captured = { id: string; line?: string; task?: boolean }

/** The first 80 characters, for a toast's description. */
export const preview = (text: string) => (text.length > 80 ? text.slice(0, 80) + '…' : text)

export function toastCaptured(
  r: Captured,
  text: string,
  opts: {
    icon: string
    /** Opens what it went into. */
    open: () => void
    /** Reloads the page's data after an undo. */
    refresh: () => void
    /** Set when it went to another day than today (sent late): that day, as the toast says it. */
    day?: string
  },
) {
  const line = r.line
  const undo = line
    ? (done: string) => async () => {
        const u = await undoCapture({ data: { id: r.id, line } }).catch(() => null)
        opts.refresh()
        toast(u?.ok ? done : 'It was changed since, so it stays')
      }
    : null
  const description = preview(text)
  if (r.task)
    return toast(opts.day ? `Added to To-do (${opts.day})` : 'Added to To-do', {
      icon: '✅',
      description,
      action: undo ? { label: 'Undo', onClick: undo('Removed from To-do') } : undefined,
    })
  return toast(opts.day ? `Added to ${opts.day}` : 'Added to today', {
    icon: opts.icon,
    description,
    action: { label: 'Open', onClick: opts.open },
    cancel: undo ? { label: 'Undo', onClick: undo('Removed from today') } : undefined,
  })
}
