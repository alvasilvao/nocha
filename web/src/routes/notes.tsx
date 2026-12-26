import { Outlet, createFileRoute } from '@tanstack/react-router'

// A note is a page of Nocha, beside its side panel. The way to one: the notes explorer (routes/folders.$.tsx).
export const Route = createFileRoute('/notes')({
  head: () => ({ meta: [{ title: 'Notes · Nocha' }] }),
  component: Outlet,
})
