// At the end of a step of Finish setting up, once it's done: the way to the next one, until none is left.
import { useLoaderData } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { SetupStepLink } from '#/components/SetupStepLink'
import { buttonVariants } from '#/components/ui/button'
import type { SetupStep } from '#/functions/welcome'
import { STEPS, nextStep } from '#/lib/setup-steps'

/** `but`: a step the page already has its own button for. */
export function SetupNext({ after, but }: { after: SetupStep; but?: SetupStep }) {
  const left = useLoaderData({ from: '__root__', select: (d) => d.setup.left })
  const next = nextStep(left)
  if (!next || next === but || left.includes(after)) return null
  return (
    <SetupStepLink step={next} className={buttonVariants()}>
      Next: {STEPS[next].name} <ArrowRight className="size-4" />
    </SetupStepLink>
  )
}
