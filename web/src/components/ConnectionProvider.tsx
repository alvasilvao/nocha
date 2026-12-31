import { useEffect, useState } from 'react'
import { Connection } from '#/components/ConnectionStatus'
import { useOffline } from '#/lib/offline'
import { useOutbox } from '#/lib/outbox'

/** Keep one timer across page changes. A normal send finishes before it needs an indicator. */
export function ConnectionProvider({ children }: { children: React.ReactNode }) {
  const offline = useOffline()
  const waiting = useOutbox().filter((o) => !o.failed).length
  const [slow, setSlow] = useState(false)
  const any = waiting > 0
  useEffect(() => {
    if (!any) return setSlow(false)
    const t = setTimeout(() => setSlow(true), 2000)
    return () => clearTimeout(t)
  }, [any])
  const status = offline || (any && slow) ? { offline, waiting } : null
  return <Connection value={status}>{children}</Connection>
}
