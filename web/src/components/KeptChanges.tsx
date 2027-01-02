// Changes Nocha failed at, kept on this device (lib/outbox.ts): a toast on any page, to try again or drop them.
// A to-do added has its own place for that, on To-do.
import { useEffect } from 'react'
import { toast } from 'sonner'
import { discard, retry, useOutbox } from '#/lib/outbox'

const ID = 'kept-changes'

export function KeptChanges() {
  const ids = useOutbox()
    .flatMap((o) => (o.failed && o.kind !== 'todo-add' && o.id !== undefined ? [o.id] : []))
    .join(',')
  useEffect(() => {
    if (!ids) return void toast.dismiss(ID)
    const all = ids.split(',').map(Number)
    const each = async (fn: (id: number) => Promise<void>) => {
      for (const id of all) await fn(id)
    }
    toast.error(all.length === 1 ? 'A change couldn’t be saved. It’s kept on this device.' : `${all.length} changes couldn’t be saved. They’re kept on this device.`, {
      id: ID,
      duration: Infinity,
      action: { label: 'Try again', onClick: () => void each(retry) },
      cancel: { label: 'Drop', onClick: () => void each(discard) },
    })
  }, [ids])
  return null
}
