import { CloudOff, CloudUpload } from 'lucide-react'
import { createContext, useContext } from 'react'
import { deviceOffline } from '#/lib/offline'

export const Connection = createContext<{ offline: boolean; waiting: number } | null>(null)

const places = {
  logo: 'hidden text-white/80 md:inline-flex',
  // Outside the button so its touch target and slide-to-type gesture stay the same.
  add: 'pointer-events-none absolute top-1/2 right-full mr-2 inline-flex -translate-y-1/2 rounded-lg bg-(--panel) p-2 text-white shadow-sm',
  header: 'inline-flex opacity-75 md:hidden',
}

export function ConnectionStatus({ place }: { place: keyof typeof places }) {
  const status = useContext(Connection)
  if (!status) return null
  const { offline, waiting } = status
  const Icon = offline ? CloudOff : CloudUpload
  const label = !offline ? 'Sending' : deviceOffline() ? 'Offline' : 'Unreachable'
  const detail = !offline ? label : deviceOffline() ? 'Offline · saved copy' : 'Nocha not answering · saved copy'
  const title = waiting ? `${detail} · ${waiting} waiting` : detail
  return (
    <span role="status" title={title} className={`shrink-0 items-center gap-1 text-xs font-medium tabular-nums ${places[place]}`}>
      <span className="sr-only">{title}</span>
      <Icon aria-hidden className="size-4" />
      {place === 'logo' && <span aria-hidden>{label}</span>}
      {waiting > 0 && <span aria-hidden>{waiting}</span>}
    </span>
  )
}
