import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { Empty } from '#/components/PaneHeader'
import { needsWelcome, openedWelcome } from '#/functions/welcome'
import { isNarrow } from '#/lib/viewport'
import { channelLink } from '#/lib/channel-link'

// On a phone the channel list (in the layout) is the home screen; on a wide screen Home opens the Journal
// in the right pane (replacing /, so Back doesn't land on an empty pane). A new install opens, once, on
// Welcome (Settings → Welcome), beside Finish setting up; on a phone the list is already there.
export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const navigate = useNavigate()
  useLayoutEffect(() => {
    let gone = false
    void needsWelcome()
      .catch(() => false)
      .then((welcome) => {
        if (gone || isNarrow()) return
        if (welcome) {
          void openedWelcome().catch(() => {})
          void navigate({ to: '/settings/{-$section}', params: { section: 'welcome' }, replace: true })
        } else void navigate({ ...channelLink('journal'), replace: true })
      })
    return () => {
      gone = true
    }
  }, [navigate])
  return <Empty>Pick a channel.</Empty>
}
