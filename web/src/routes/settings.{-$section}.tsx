import { Link, createFileRoute, notFound, useRouter, useLoaderData } from '@tanstack/react-router'
import { Lightbulb, Settings } from 'lucide-react'
import { AiSettings } from '#/components/AiSettings'
import { CalendarSettings } from '#/components/CalendarSettings'
import { ConnectorSettings } from '#/components/ConnectorSettings'
import { Housekeeping } from '#/components/Housekeeping'
import { Confinement, NotesSetup } from '#/components/NotesSetup'
import { WantEnd } from '#/components/LookAround'
import { PaneHeader } from '#/components/PaneHeader'
import { SetupNext } from '#/components/SetupNext'
import { PushSettings } from '#/components/PushSettings'
import { VoiceSetup } from '#/components/VoiceSetup'
import { About } from '#/components/settings/About'
import { Appearance } from '#/components/settings/Appearance'
import { Instructions } from '#/components/settings/Instructions'
import { SilencedChannels, WhenToNotify } from '#/components/settings/Notifications'
import { PhoneSettings } from '#/components/settings/PhoneSettings'
import { Profile } from '#/components/settings/Profile'
import { SectionList } from '#/components/settings/SectionList'
import { Stats } from '#/components/settings/Stats'
import { Usage } from '#/components/settings/Usage'
import { Group, Row, Section } from '#/components/settings/parts'
import { TidyTodosChoice } from '#/components/settings/TidyTodosChoice'
import { Welcome } from '#/components/settings/Welcome'
import { useSettings } from '#/components/settings/use-settings'
import { getPushConfig } from '#/functions/push'
import { getSettings, getTimeZone } from '#/functions/settings'
import { getNochaVersion } from '#/functions/version'
import { getVoiceUsage } from '#/functions/voice'
import { isSettingsSection } from '#/lib/settings'
import type { SettingsSection } from '#/lib/settings'

/** Welcome is a page of its own, though it's kept here. */
const titleOf = (section?: string) => (section === 'welcome' ? 'Welcome' : 'Settings')

// The parts: components/settings/, and a component of its own for each that has much to set up.
// All of the same parts (components/settings/parts.tsx).
// One section at a time (/settings/voice). None named: on a phone the list of sections, on a
// computer Profile (the side panel lists them there).
export const Route = createFileRoute('/settings/{-$section}')({
  beforeLoad: ({ params }) => {
    if (params.section !== undefined && !isSettingsSection(params.section)) throw notFound()
  },
  loader: async () => {
    const [settings, voice, push, version, zone] = await Promise.all([
      getSettings(),
      getVoiceUsage(),
      getPushConfig(),
      getNochaVersion(),
      getTimeZone(),
    ])
    return { settings, voice, push, version, zone }
  },
  head: ({ params }) => ({ meta: [{ title: `${titleOf(params.section)} · Nocha` }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const router = useRouter()
  const { settings: initial, voice, push, version, zone } = Route.useLoaderData()
  // beforeLoad has let only a section's name through.
  const section = Route.useParams().section as SettingsSection | undefined
  const { settings, change } = useSettings(initial)
  const unchosen = useLoaderData({ from: '__root__', select: (d) => d.setup.left.includes('profile') })

  // Shown: the section named, else Profile on a computer and the list on a phone.
  const shows = (id: SettingsSection) =>
    section === id ? '' : !section && id === 'profile' ? 'hidden md:block' : 'hidden'

  return (
    <div>
      <PaneHeader title={titleOf(section)} icon={section === 'welcome' ? <Lightbulb /> : <Settings />} />
      <div className="page-column px-4 py-6 md:px-8">
        {!section && <SectionList />}
        <Profile settings={settings} change={change} className={shows('profile')} zone={zone} unchosen={unchosen} next={<SetupNext after="profile" />} />

        <Appearance settings={settings} change={change} className={shows('appearance')} />

        <Section id="notes" title="Notes" about="Your space, daily notes and history." className={shows('notes')}>
          {section === 'notes' && <NotesSetup />}
          <TidyTodosChoice settings={settings} change={change} />
          {section === 'notes' && <SetupNext after="notes" />}
        </Section>

        <Section
          id="instructions"
          title="Instructions"
          about={
            <>
              What Nocha follows when it answers you, in a DM or a thread, about your notes: where things go, and what it may change. Scheduled jobs don’t read
              this: each has its own instructions, on the{' '}
              <Link to="/agents" className="text-primary underline">
                Agents
              </Link>{' '}
              page.
            </>
          }
          className={shows('instructions')}
        >
          {section === 'instructions' && <Instructions />}
        </Section>

        <Section
          id="calendar"
          title="Calendar"
          about="See your Google Calendar, or any other with an iCal address, on Nocha’s Calendar. Read-only: you change events where they are now."
          className={shows('calendar')}
        >
          {section === 'calendar' && (
            <>
              <CalendarSettings />
              <WantEnd step="calendar" />
            </>
          )}
        </Section>

        <Section
          id="connectors"
          title="Connectors"
          about="Services your jobs can use, such as Notion or GitHub, and who can use what. A job has only the ones you give it: when you make it, or by asking Nocha."
          className={shows('connectors')}
        >
          {section === 'connectors' && <ConnectorSettings />}
        </Section>

        <PhoneSettings open={section === 'phone'} className={shows('phone')} />

        <Section
          id="notifications"
          title="Notifications"
          about="New posts and alerts on this device, even with Nocha closed. Per channel: its menu (right-click, or long-press on a phone) › Turn off notifications."
          className={shows('notifications')}
        >
          <PushSettings config={push} />
          <WhenToNotify settings={settings} change={change} />
          <SilencedChannels />
        </Section>

        <Section id="ai" title="AI" about="What runs the jobs and answers in threads. Bring your own subscription, API key or local model." className={shows('ai')}>
          {section === 'ai' && (
            <>
              <Confinement />
              <p className="text-sm text-muted-foreground">
                Your notes are kept on the computer Nocha runs on. What a job or a reply works on, with the notes it reads, goes to your AI’s provider, or to
                your own model’s server. A job that uses the web also visits pages.
              </p>
              <AiSettings onChanged={() => void router.invalidate()} next={<SetupNext after="ai" />} />
            </>
          )}
        </Section>

        <Section id="voice" title="Voice" about="Talk instead of typing." className={shows('voice')}>
          {section === 'voice' && (
            <VoiceSetup chosen={voice.chosen} setUp={voice.setUp} custom={voice.custom} musePrice={voice.musePrice} onSaved={() => void router.invalidate()} />
          )}
          {voice.requests > 0 && (
            <Group title="This month">
              <Row
                label={`${voice.minutes.toFixed(1)} min · $${voice.cost.toFixed(2)}`}
                hint={`${voice.requests} ${voice.requests === 1 ? 'recording' : 'recordings'}${voice.failed ? `, ${voice.failed} failed` : ''}`}
              />
            </Group>
          )}
          {section === 'voice' && <WantEnd step="voice" />}
        </Section>

        <Section
          id="housekeeping"
          title="Housekeeping"
          about={
            <>
              What Nocha runs on its own: posting job results, committing your notes, the nightly backup. A failure also goes to ~alerts. Jobs are on the{' '}
              <Link to="/agents" className="text-primary underline">
                Agents
              </Link>{' '}
              page.
            </>
          }
          className={shows('housekeeping')}
        >
          {section === 'housekeeping' && <Housekeeping />}
        </Section>

        <Section id="stats" title="Stats" about="What your agents use, how much this Nocha holds, and the space it takes." className={shows('stats')}>
          {section === 'stats' && (
            <>
              <Usage />
              <Stats />
            </>
          )}
        </Section>

        {section === 'welcome' && <Welcome />}

        <About version={version} open={section === 'about'} className={shows('about')} />
      </div>
    </div>
  )
}
