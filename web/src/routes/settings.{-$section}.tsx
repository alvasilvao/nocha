import { Link, createFileRoute, notFound, useRouter, useLoaderData } from '@tanstack/react-router'
import { useEffect } from 'react'
import { AiSettings } from '#/components/AiSettings'
import { CalendarSettings } from '#/components/CalendarSettings'
import { Housekeeping } from '#/components/Housekeeping'
import { Confinement, NotesSetup } from '#/components/NotesSetup'
import { PaneHeader } from '#/components/PaneHeader'
import { SetupNext } from '#/components/SetupNext'
import { PushSettings } from '#/components/PushSettings'
import { Updates } from '#/components/Updates'
import { VoiceSetup } from '#/components/VoiceSetup'
import { About } from '#/components/settings/About'
import { Appearance, TabOrder } from '#/components/settings/Appearance'
import { QuietHours, SilencedChannels, TodoReminders } from '#/components/settings/Notifications'
import { PhoneSettings } from '#/components/settings/PhoneSettings'
import { Profile } from '#/components/settings/Profile'
import { SectionList } from '#/components/settings/SectionList'
import { TidyTodosChoice } from '#/components/settings/TidyTodosChoice'
import { useSettings } from '#/components/settings/use-settings'
import { getPushConfig } from '#/functions/push'
import { getSettings } from '#/functions/settings'
import { getNochaVersion } from '#/functions/version'
import { getVoiceUsage } from '#/functions/voice'
import { isSettingsSection } from '#/lib/settings'
import type { SettingsSection } from '#/lib/settings'
import { cn } from '#/lib/utils'

// The parts: components/settings/, and a component of its own for each that has much to set up.
// One section at a time (/settings/voice). None named: on a phone the list of sections, on a
// computer Profile (the side panel lists them there).
export const Route = createFileRoute('/settings/{-$section}')({
  beforeLoad: ({ params }) => {
    if (params.section !== undefined && !isSettingsSection(params.section)) throw notFound()
  },
  loader: async () => {
    const [settings, voice, push, version] = await Promise.all([getSettings(), getVoiceUsage(), getPushConfig(), getNochaVersion()])
    return { settings, voice, push, version }
  },
  head: () => ({ meta: [{ title: 'Settings · Nocha' }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const router = useRouter()
  const { settings: initial, voice, push, version } = Route.useLoaderData()
  // beforeLoad has let only a section's name through.
  const section = Route.useParams().section as SettingsSection | undefined
  const { settings, change } = useSettings(initial)
  const unchosen = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('profile') })

  // Each section starts at its top: on a computer the router doesn't reset the pane.
  useEffect(() => {
    window.scrollTo(0, 0)
    document.getElementById('pane')?.scrollTo(0, 0)
  }, [section])

  // Shown: the section named, else Profile on a computer and the list on a phone.
  const shows = (id: SettingsSection) =>
    section === id ? '' : !section && id === 'profile' ? 'hidden md:block' : 'hidden'

  return (
    <div>
      <PaneHeader title="Settings" />
      <div className="px-4 py-6 md:px-8">
        {!section && <SectionList />}
        <Profile settings={settings} change={change} className={shows('profile')} unchosen={unchosen} next={<SetupNext after="profile" />} />

        <Appearance settings={settings} change={change} className={shows('appearance')} />
        <TabOrder settings={settings} change={change} className={cn('mt-10', shows('appearance'))} />

        <section id="notes" className={cn('space-y-4', shows('notes'))}>
          <h3 className="text-base font-semibold">Notes</h3>
          {section === 'notes' && <NotesSetup />}
          <TidyTodosChoice settings={settings} change={change} />
          {section === 'notes' && <SetupNext after="notes" />}
        </section>

        <section id="calendar" className={cn('space-y-4', shows('calendar'))}>
          <div>
            <h3 className="text-base font-semibold">Calendar</h3>
            <p className="text-sm text-muted-foreground">
              See your Google Calendar, or any other with an iCal address, on Nocha’s Calendar. Read-only: you change events where they are now.
            </p>
          </div>
          {section === 'calendar' && <CalendarSettings />}
        </section>

        <PhoneSettings settings={settings} change={change} open={section === 'phone'} className={shows('phone')} />

        <section id="notifications" className={cn('space-y-6', shows('notifications'))}>
          <PushSettings config={push} />
          <TodoReminders settings={settings} change={change} />
          <QuietHours settings={settings} change={change} />
          <SilencedChannels />
        </section>

        <section id="ai" className={cn('space-y-2', shows('ai'))}>
          <div>
            <h3 className="text-base font-semibold">AI</h3>
            <p className="text-sm text-muted-foreground">What runs the jobs and answers in threads. Bring your own subscription or API key.</p>
          </div>
          {section === 'ai' && (
            <>
              <Confinement />
              <AiSettings onChanged={() => void router.invalidate()} />
              <SetupNext after="claude" />
            </>
          )}
        </section>

        <section id="voice" className={cn('space-y-2', shows('voice'))}>
          <div>
            <h3 className="text-base font-semibold">Voice</h3>
            <p className="text-sm text-muted-foreground">Talk instead of typing.</p>
          </div>
          {voice.requests > 0 && (
            <p className="text-sm">
              This month: <span className="font-medium tabular-nums">{voice.minutes.toFixed(1)} min</span>
              {' · '}
              <span className="tabular-nums">${voice.cost.toFixed(2)}</span>
              <span className="text-muted-foreground">
                {' · '}
                {voice.requests} {voice.requests === 1 ? 'recording' : 'recordings'}
                {voice.failed ? `, ${voice.failed} failed` : ''}
              </span>
            </p>
          )}
          {section === 'voice' && (
            <VoiceSetup chosen={voice.chosen} setUp={voice.setUp} custom={voice.custom} musePrice={voice.musePrice} onSaved={() => void router.invalidate()} />
          )}
        </section>

        <section id="housekeeping" className={cn('space-y-2', shows('housekeeping'))}>
          <div>
            <h3 className="text-base font-semibold">Housekeeping</h3>
            <p className="text-sm text-muted-foreground">
              What Nocha runs on its own: posting job results, committing your notes, the nightly backup. A failure also goes to #alerts. Jobs are on the{' '}
              <Link to="/agents" className="underline underline-offset-4">
                Agents
              </Link>{' '}
              page.
            </p>
          </div>
          {section === 'housekeeping' && <Housekeeping />}
        </section>

        <section id="updates" className={cn('space-y-3', shows('updates'))}>
          <h3 className="text-base font-semibold">Updates</h3>
          {section === 'updates' && <Updates />}
        </section>

        <About version={version} className={shows('about')} />
      </div>
    </div>
  )
}
