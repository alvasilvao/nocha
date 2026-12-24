// A change on the Agents page: made, said if it fails, and shown.
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { errorText } from '#/lib/errors'

/** Runs a change, says so if it fails, and reloads the page's data. */
export function useChange() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const change = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await f()
      if (done) toast(done)
      await router.invalidate()
      return true
    } catch (e) {
      toast.error(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, change }
}
