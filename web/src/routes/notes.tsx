import { Outlet, createFileRoute } from '@tanstack/react-router'

// Notes live inside Nocha: the tree shows in Nocha's side panel (the root's loader brings it)
// and the open note on the right.
export const Route = createFileRoute('/notes')({
  head: () => ({ meta: [{ title: 'Notes · Nocha' }] }),
  component: Outlet,
})
