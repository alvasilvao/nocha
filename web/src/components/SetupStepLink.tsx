// A step of Finish setting up, as the thing to press: a link to where it's done. What it looks like is the
// caller's.
import { Link, useLoaderData } from '@tanstack/react-router'
import type { SetupStep } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'
import { STEPS } from '#/lib/setup-steps'

export function SetupStepLink({ step, className, children, ref, ...rest }: {
  step: SetupStep
  className?: string
  children: React.ReactNode
  ref?: React.RefObject<HTMLAnchorElement | null>
  'aria-current'?: 'step'
  'data-menu'?: ''
}) {
  const channel = useLoaderData({ from: '__root__', select: (d) => d.setup.channel ?? null })
  // Try a channel is done in the Getting started channel; that removed, in the Journal.
  const link = step === 'channel' ? channelLink(channel ?? 'journal') : STEPS[step].link
  return (
    <Link ref={ref} {...link} className={className} {...rest}>
      {children}
    </Link>
  )
}
