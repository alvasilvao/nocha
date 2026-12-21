import { createFileRoute, redirect } from '@tanstack/react-router'

// The Schedule page is the Agents page now (each job's times, runs and log on its agent's card); the
// housekeeping is in Settings → Housekeeping. Old links and bookmarks land there.
export const Route = createFileRoute('/schedule')({
  beforeLoad: () => {
    throw redirect({ to: '/agents', replace: true })
  },
})
