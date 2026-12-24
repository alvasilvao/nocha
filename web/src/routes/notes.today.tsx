import { createFileRoute, redirect } from '@tanstack/react-router'
import { channelLink } from '#/lib/channel-link'

// /notes/today (old links and bookmarks): today's note is a post in the Journal, opened there to write in.
export const Route = createFileRoute('/notes/today')({
  beforeLoad: () => {
    throw redirect({ ...channelLink('journal'), hash: 'today', replace: true })
  },
})
