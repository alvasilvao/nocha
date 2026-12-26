import { createFileRoute, redirect } from '@tanstack/react-router'

// /notes: the notes explorer, at the top folder (routes/folders.$.tsx).
export const Route = createFileRoute('/notes/')({
  beforeLoad: () => {
    throw redirect({ to: '/folders/$', params: { _splat: '' }, search: {}, replace: true })
  },
})
