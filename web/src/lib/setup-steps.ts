// The steps of Finish setting up (server/setup.server.ts says which are left): their names and where each is
// done. For the list (components/SetupList.tsx) and the way on at the end of each (components/SetupNext.tsx).
import type { LinkProps } from '@tanstack/react-router'
import { BriefcaseBusiness, CalendarDays, MessageCircle, Mic, NotebookText, Smartphone, Sparkles, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SetupStep } from '#/functions/welcome'
import { DM_CHANNEL } from '#/lib/dm'

/** To get started, in order. */
export const FIRST: SetupStep[] = ['notes', 'profile', 'claude', 'job']
/** Optional. */
export const LATER: SetupStep[] = ['dm', 'phone', 'voice', 'calendar']

const settings = (section: string): LinkProps => ({ to: '/settings/{-$section}', params: { section } })
export const STEPS: Record<SetupStep, { name: string; icon: LucideIcon; link: LinkProps }> = {
  notes: { name: 'Choose your notes folder', icon: NotebookText, link: settings('notes') },
  profile: { name: 'Your name and emoji', icon: UserRound, link: settings('profile') },
  claude: { name: 'Sign in to your AI', icon: Sparkles, link: settings('ai') },
  job: { name: 'Superpower your notes', icon: BriefcaseBusiness, link: { to: '/superpower' } },
  dm: { name: 'DM an agent', icon: MessageCircle, link: { to: '/c/$channel/{-$thread}', params: { channel: DM_CHANNEL, thread: undefined } } },
  phone: { name: 'Add a phone or laptop', icon: Smartphone, link: settings('phone') },
  voice: { name: 'Choose how to dictate', icon: Mic, link: settings('voice') },
  calendar: { name: 'Show your calendar', icon: CalendarDays, link: settings('calendar') },
}

/** The one to do now: the first left of those to get started. */
export const nextStep = (left: SetupStep[]) => FIRST.find((s) => left.includes(s)) ?? null
