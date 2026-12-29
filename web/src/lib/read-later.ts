// Which links are on Read later, the same for the whole page: a link's menu says Save or Remove by it, wherever it is
// (a post, a note, a saved article, a to-do). Nocha's list comes with the side panel (routes/__root.tsx); a change of
// mine counts at once, and is taken back if Nocha refuses it. Browser only.
import { toast } from 'sonner'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

let listed: ReadonlySet<string> = new Set()
/** Mine that the list may not have yet. `sending`: Nocha hasn't answered. */
const mine = new Map<string, { on: boolean; sending: boolean }>()

export const isSaved = (url: string) => mine.get(url)?.on ?? listed.has(url)

/** The list as Nocha has it now. */
export function setSavedUrls(urls: readonly string[]) {
  listed = new Set(urls)
  for (const [url, m] of mine) if (!m.sending) mine.delete(url)
}

/** Saves a link to Read later (`on`) or takes it off, with Undo. `messageId`: the post it's in, which the list then names. */
export async function changeReadLater(url: string, on: boolean, messageId?: number, undoable = true) {
  mine.set(url, { on, sending: true })
  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  let r: 'sent' | 'queued'
  try {
    r = await enqueue(messageId !== undefined ? { kind: 'later-save', messageId, url, on } : on ? { kind: 'later-add', url } : { kind: 'later-remove', url })
  } catch (e) {
    mine.delete(url)
    failed(e, "Couldn't update Read later")
    return
  }
  mine.set(url, { on, sending: false })
  if (r === 'queued') return savedOffline(on ? 'Saved to Read later on this device' : 'Taken off Read later on this device')
  if (undoable)
    toast(on ? 'Saved to Read later' : 'Removed from Read later', {
      icon: '📖',
      action: { label: 'Undo', onClick: () => changeReadLater(url, !on, messageId, false) },
    })
}
