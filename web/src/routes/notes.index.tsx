import { createFileRoute, redirect } from '@tanstack/react-router'

// /notes (old links and bookmarks): the notes tree is on Home now, under the channels.
export const Route = createFileRoute('/notes/')({
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true })
  },
})
