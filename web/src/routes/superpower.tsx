// Superpower your notes: a step of Finish setting up, and on New job while one of its jobs is missing.
import { createFileRoute } from '@tanstack/react-router'
import { Zap } from 'lucide-react'
import { PaneHeader } from '#/components/PaneHeader'
import { StarterDay } from '#/components/StarterDay'
import { getStarter } from '#/functions/starter'

export const Route = createFileRoute('/superpower')({
  head: () => ({ meta: [{ title: 'Superpower your notes · Nocha' }] }),
  loader: () => getStarter(),
  component: Superpower,
})

function Superpower() {
  return (
    <div>
      <PaneHeader title="Superpower your notes" icon={<Zap />} />
      <div className="mx-auto max-w-2xl px-4 py-6 pb-[20vh] text-sm">
        <StarterDay starter={Route.useLoaderData()} />
      </div>
    </div>
  )
}
