// The Getting started channel (server/getting-started.server.ts): what ends it, under its last post, its removal (in its
// menu in the side panel), and the button in Help that brings it.
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { ChannelIcon } from '#/components/ChannelIcon'
import { LookAround } from '#/components/LookAround'
import { toastDeleted } from '#/components/delete-toast'
import { Button } from '#/components/ui/button'
import { deleteFolder } from '#/functions/notes'
import { openGettingStarted } from '#/functions/welcome'
import { channelAt, channelLink } from '#/lib/channel-link'
import { failed } from '#/lib/notice'

/** Under its last post. */
export const GettingStartedEnd = () => <LookAround step="channel" className="mx-4 mt-4 md:mx-5" />

/** Removes the channel, by deleting its folder: it goes to the trash, and Undo brings it back. */
export async function removeGettingStarted(router: ReturnType<typeof useRouter>, channel: { name: string; folder: string }) {
  try {
    const r = await deleteFolder({ data: channel.folder })
    if (!r.ok) throw new Error(r.error)
    toastDeleted('Removed Getting started', r.undo, () => router.invalidate())
    if (channelAt(router.state.location.pathname) === channel.name) await router.navigate({ ...channelLink('journal'), replace: true })
    await router.invalidate()
  } catch (e) {
    failed(e, "Couldn't remove it")
  }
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
      <ChannelIcon /> Open Getting started
    </Button>
  )
}
