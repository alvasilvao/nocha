import { CloudOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deviceOffline, useOffline } from '#/lib/offline'
import { useOutbox } from '#/lib/outbox'

/** How long a send takes before the pill says so. */
const SENDING_AFTER_MS = 2000

/**
 * A small pill at the top while Nocha can't be reached (this device offline, or Nocha not
 * answering: restarting, say): what's on screen is the copy this device
 * kept (public/sw.js), and changes made meanwhile wait here (lib/outbox.ts). Also shows while
 * changes are still waiting after the connection is back, until they're sent. A change sent at once
 * doesn't show it.
 */
export function OfflineBar() {
  const offline = useOffline()
  const waiting = useOutbox().filter((o) => !o.failed).length
  // Online, only a send that takes a while: every change waits here for a moment.
  const [slow, setSlow] = useState(false)
  const any = waiting > 0
  useEffect(() => {
    if (!any) return setSlow(false)
    const t = setTimeout(() => setSlow(true), SENDING_AFTER_MS)
    return () => clearTimeout(t)
  }, [any])
  if (!offline && !(waiting && slow)) return null
  const state = !offline ? 'Sending' : deviceOffline() ? 'Offline · saved copy' : 'Nocha not answering · saved copy'
  const parts = [state, waiting ? `${waiting} waiting` : '']
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4px)] z-40 flex justify-center"
    >
      <span className="flex items-center gap-1.5 rounded-full border bg-background/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
        <CloudOff className="size-3.5" />
        {parts.filter(Boolean).join(' · ')}
      </span>
    </div>
  )
}
