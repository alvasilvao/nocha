// The Getting started channel (server/getting-started.server.ts): what ends it, under its last post, and the button in Help that
// brings it.
import { useNavigate, useRouter } from '@tanstack/react-router'
import { Hash, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LookAround } from '#/components/LookAround'
import { toastDeleted } from '#/components/delete-toast'
import { Button } from '#/components/ui/button'
import { deleteFolder } from '#/functions/notes'
import { openGettingStarted } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'
import { failed } from '#/lib/notice'

/** `folder`: the channel's. Removing it is deleting that: it goes to the trash, and Undo brings it back. */
export function GettingStartedEnd({ folder }: { folder: string }) {
  const router = useRouter()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      const r = await deleteFolder({ data: folder })
      if (!r.ok) throw new Error(r.error)
      toastDeleted('Removed Getting started', r.undo, () => router.invalidate())
      await navigate({ ...channelLink('journal'), replace: true })
      await router.invalidate()
    } catch (e) {
      failed(e, "Couldn't remove it")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3 px-4 pt-4 md:px-5">
      <LookAround step="channel" />
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void remove()}>
        <Trash2 /> Remove Getting started
      </Button>
    </div>
  )
}

export function OpenGettingStarted() {
  const router = useRouter()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    try {
      const name = await openGettingStarted()
      await router.invalidate()
      await navigate(channelLink(name))
    } catch (e) {
      failed(e, "Couldn't open it")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={() => void open()}>
      <Hash /> Open Getting started
    </Button>
  )
}
