// What a toast says when something can't reach Nocha (offline, or Nocha restarting): a plain
// note saying so, not an error. A change kept on this device (lib/outbox.ts) says it's kept; one
// that couldn't be kept says it didn't go through. Browser only.
import { toast } from 'sonner'
import { errorText, isUnavailable } from '#/lib/errors'
import { deviceOffline } from '#/lib/offline'

const ICON = '📴'
const away = () => (deviceOffline() ? 'You’re offline' : 'Nocha isn’t answering')

/**
 * A change kept on this device until Nocha can be reached: says so. One toast at a time (the
 * same id), so marking several things read offline doesn't stack them.
 */
export function savedOffline(what = 'Saved on this device') {
  toast(`${away()}. ${what}: it goes to Nocha when it’s back.`, { icon: ICON, id: 'offline-saved' })
}

/**
 * Something that couldn't be done. Nocha out of reach: a note saying so (try again once it's
 * back); anything else: the error, after `what` (e.g. "Couldn’t save the quote").
 */
export function failed(e: unknown, what?: string) {
  if (isUnavailable(e)) return void toast(`${away()}, so that didn’t go through. Try again once it’s back.`, { icon: ICON, id: 'offline' })
  toast.error(what ? `${what}: ${errorText(e)}` : errorText(e))
}

/** Automatic requests have no action to retry. The pill already shows lost connectivity. */
export function backgroundFailed(e: unknown, what?: string) {
  if (!isUnavailable(e)) failed(e, what)
}
