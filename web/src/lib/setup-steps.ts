// The steps of Finish setting up (server/setup.server.ts says which are left): their names and where each is
// done. For the list (components/SetupList.tsx) and the way on at the end of each (components/SetupNext.tsx).
import type { LinkProps } from '@tanstack/react-router'
import { BriefcaseBusiness, CalendarDays, FolderOpen, Hash, Keyboard, LayoutList, MessageCircle, Mic, NotebookText, PenLine, Smartphone, Sparkles, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SetupStep } from '#/functions/welcome'
import { DM_CHANNEL } from '#/lib/dm'
import { channelLink } from '#/lib/channel-link'
import { WANT } from '#/lib/look-around'

/** To get started, in order. */
export const FIRST: SetupStep[] = ['notes', 'profile', 'claude', 'job', 'write']

const settings = (section: string): LinkProps => ({ to: '/settings/{-$section}', params: { section } })
/** Where each is done, but for Try a channel (components/SetupStepLink.tsx). */
export const STEPS: Record<SetupStep, { name: string; icon: LucideIcon; link?: LinkProps }> = {
  notes: { name: 'Choose your notes folder', icon: NotebookText, link: settings('notes') },
  profile: { name: 'Your name', icon: UserRound, link: settings('profile') },
  claude: { name: 'Sign in to your AI', icon: Sparkles, link: settings('ai') },
  job: { name: 'Superpower your notes', icon: BriefcaseBusiness, link: { to: '/superpower' } },
  write: { name: 'Write today’s note', icon: PenLine, link: { ...channelLink('journal'), hash: 'today' } },
  channel: { name: 'Try a channel', icon: Hash },
  explore: { name: 'Explore your notes', icon: FolderOpen, link: { to: '/folders/$', params: { _splat: '' }, search: {} } },
  keys: { name: 'Learn the shortcuts', icon: Keyboard, link: { to: '/help', hash: 'keys' } },
  section: { name: 'Make a section', icon: LayoutList, link: { to: '/new-section' } },
  dm: { name: 'Message Nocha', icon: MessageCircle, link: channelLink(DM_CHANNEL) },
  phone: { name: 'Add a phone or laptop', icon: Smartphone, link: settings('phone') },
  voice: { name: 'Choose how to dictate', icon: Mic, link: settings('voice') },
  calendar: { name: 'Show your calendar', icon: CalendarDays, link: settings('calendar') },
}

/** The one to do after `after` (none: the first of all), in the list's own order: the first left of those to get started, then the one below it
 * under When you want, and past the last, any left above. */
export function nextStep(left: SetupStep[], after?: SetupStep) {
  const below = WANT.slice(WANT.findIndex((s) => s === after) + 1)
  return [...FIRST, ...below, ...WANT].find((s) => s !== after && left.includes(s)) ?? null
}
