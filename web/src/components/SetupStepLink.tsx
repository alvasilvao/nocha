// A step of Finish setting up, as the thing to press: a link to where it's done, or, for Make a section, a button
// that starts one. What it looks like is the caller's.
import { Link, useLoaderData } from '@tanstack/react-router'
import { useNewSection } from '#/components/PanelSections'
import type { SetupStep } from '#/functions/welcome'
import { channelLink } from '#/lib/channel-link'
import { STEPS } from '#/lib/setup-steps'

export function SetupStepLink({ step, className, children, ref, ...rest }: {
  step: SetupStep
  className?: string
  children: React.ReactNode
  /** The link, or the button. */
  ref?: React.RefObject<HTMLElement | null>
  'aria-current'?: 'step'
  'data-menu'?: ''
}) {
  const channel = useLoaderData({ from: '__root__', select: (d) => d.setup.channel ?? null })
  const newSection = useNewSection()
  if (step === 'section')
    return (
      <button ref={ref as React.RefObject<HTMLButtonElement | null>} type="button" className={className} onClick={() => void newSection()} {...rest}>
        {children}
      </button>
    )
  // Try a channel is done in the Getting started channel; that removed, in the Journal.
  const link = step === 'channel' ? channelLink(channel ?? 'journal') : STEPS[step].link
  return (
    <Link ref={ref as React.RefObject<HTMLAnchorElement | null>} {...link} className={className} {...rest}>
      {children}
    </Link>
  )
}
