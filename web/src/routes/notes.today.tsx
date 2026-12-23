import { createFileRoute, redirect } from '@tanstack/react-router'

// /notes/today (old links and bookmarks): today's note is a post in #daily, opened there to write in.
export const Route = createFileRoute('/notes/today')({
  beforeLoad: () => {
    throw redirect({ to: '/c/$channel/{-$thread}', params: { channel: 'daily', thread: undefined }, hash: 'today', replace: true })
  },
})
