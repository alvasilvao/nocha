// Mark all read, from the menu of a row or a place (ChannelList.tsx, NavRail.tsx) rather than its page.
import { toast } from 'sonner'
import { getNotesNews } from '#/functions/catch-up'
import { changeKey } from '#/lib/change-key'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

/** Marks everything a shortcut counts as read, as its page's own Mark all does, with Undo. Offline, kept here and sent when Nocha is back. */
export async function markAll(what: 'home' | 'posts' | 'notes' | 'threads' | 'reminders') {
  const done = what === 'notes' ? 'All marked seen' : 'All marked read'
  const undoKey = changeKey()
  try {
    const r =
      what === 'posts' || what === 'home'
        ? // Home's count has the thread answers and the reminders too.
          await enqueue({ kind: 'all-read', notes: false, ...(what === 'home' && { home: true }), undoKey })
        : what === 'threads'
          ? await enqueue({ kind: 'threads-read' })
          : what === 'reminders'
          ? await enqueue({ kind: 'notifications-read', ids: 'all', read: true })
          : // Each in the version it has now: one changed since stays new.
            await enqueue({ kind: 'notes-seen', notes: (await getNotesNews()).flatMap((c) => c.notes.map((n) => ({ id: n.id, hash: n.hash }))), left: 0, undoKey })
    if (r === 'queued') return savedOffline(`${done} on this device`)
  } catch (e) {
    return failed(e, what === 'notes' ? "Couldn't mark all seen" : "Couldn't mark all read")
  }
  const undo = async () => {
    try {
      if ((await enqueue({ kind: 'reads-undo', undoKey })) === 'queued') savedOffline('Undone on this device')
    } catch (e) {
      failed(e, "Couldn't undo")
    }
  }
  // Threads' and Reminders' have no undo.
  toast(done, what === 'threads' || what === 'reminders' ? undefined : { action: { label: 'Undo', onClick: () => void undo() } })
}
