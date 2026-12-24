import { createFileRoute, redirect } from '@tanstack/react-router'

// /m/<id>: how a message's address was written until 2026-12-24. Notes have links like it.
export const Route = createFileRoute('/m/$id')({
  validateSearch: (s: Record<string, unknown>): { b?: string } => (typeof s.b === 'string' && s.b ? { b: s.b } : {}),
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: '/messages/$id', params, search, replace: true })
  },
})
