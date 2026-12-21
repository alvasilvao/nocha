import { createFileRoute, redirect } from '@tanstack/react-router'

// Welcome was a page; now it's Finish setting up, on top of the home list (components/SetupList.tsx).
// Old links (the Start here note's) go to its first step.
export const Route = createFileRoute('/welcome')({
  beforeLoad: () => {
    throw redirect({ to: '/settings', search: { section: 'notes' }, replace: true })
  },
})
