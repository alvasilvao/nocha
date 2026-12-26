// Write today's note, in Finish setting up, where it's done (the Journal, under today): a first line to add with one
// button, for when nothing comes to mind. Once something is written, by it or by you, the way to the next step.
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { Loader2, Plus } from 'lucide-react'
import { useState } from 'react'
import { SetupNext } from '#/components/SetupNext'
import { toastCaptured } from '#/components/capture-toast'
import { Button } from '#/components/ui/button'
import { saveCapture } from '#/functions/voice'
import { failed } from '#/lib/notice'

export const FIRST_LINE = 'I just installed Nocha, to get more value out of my notes.'

/** `onOpen`: shows today's note (the toast's Open). */
export function FirstLine({ onOpen }: { onOpen: () => void }) {
  const left = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('write') })
  const [asked] = useState(left) // done before you came here: nothing to say
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  if (!asked) return null
  if (!left)
    return (
      <div className="px-4 pt-3 md:px-5">
        <SetupNext after="write" />
      </div>
    )
  const add = async () => {
    setBusy(true)
    try {
      const r = await saveCapture({ data: { to: 'today', text: FIRST_LINE, at: Date.now() } })
      await router.invalidate()
      toastCaptured(r, FIRST_LINE, { icon: '📝', open: onOpen, refresh: () => void router.invalidate() })
    } catch (e) {
      failed(e, "Couldn't add it to today's note")
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="A first line" className="mx-4 mt-3 space-y-2 rounded-xl border bg-card p-3 text-sm md:mx-5">
      <p className="text-muted-foreground">Write anything above, however rough. Or start with this:</p>
      <p>“{FIRST_LINE}”</p>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void add()}>
        {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add to today’s note
      </Button>
    </section>
  )
}
