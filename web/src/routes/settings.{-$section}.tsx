import { Link, createFileRoute, getRouteApi, notFound, useRouter } from '@tanstack/react-router'
import { BellOff, BookOpen, Bot, CalendarDays, Check, ChevronRight, House, ListTodo, Monitor, Moon, Search, Sun, VolumeX } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SECTION_ICONS } from '#/components/NochaMenu'
import { IconTile } from '#/components/IconTile'
import { Bookmarklet } from '#/components/Bookmarklet'
import { HowTo } from '#/components/HowTo'
import { ShareShortcut } from '#/components/ShareShortcut'
import { PaneHeader } from '#/components/PaneHeader'
import { AiSettings } from '#/components/AiSettings'
import { CalendarSettings } from '#/components/CalendarSettings'
import { Housekeeping } from '#/components/Housekeeping'
import { VoiceSetup } from '#/components/VoiceSetup'
import { Confinement, NotesSetup } from '#/components/NotesSetup'
import { PhoneAccess } from '#/components/PhoneAccess'
import { Updates } from '#/components/Updates'
import { PushSettings } from '#/components/PushSettings'
import { ReorderList } from '#/components/ReorderList'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { setChannelFlag } from '#/functions/channels'
import { getSettings, updateSettings } from '#/functions/settings'
import type { ChannelSummary } from '#/functions/channels'
import { getPushConfig } from '#/functions/push'
import { getVoiceUsage } from '#/functions/voice'
import { getNochaVersion } from '#/functions/version'
import type { NochaVersion } from '#/functions/version'
import { DEFAULT_SETTINGS, MAX_NAME, MODES, PALETTES, PHONE_TABS, SETTINGS_GROUPS, SHARE_LINK, SHARE_TEXT, SETTINGS_SECTIONS, STYLES, TODO_REMIND_CHOICES, firstGrapheme, isSettingsSection, tabsOf } from '#/lib/settings'
import { remindLabel } from '#/lib/todo-fields'
import type { Mode, Settings, SettingsSection, Style, TabId } from '#/lib/settings'
import { cn } from '#/lib/utils'
import { failed } from '#/lib/notice'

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

const MODE_ICONS: Record<Mode, React.ComponentType<{ className?: string }>> = { light: Sun, dark: Moon, system: Monitor }

function SettingsPage() {
  const router = useRouter()
  const { settings: initial, voice, push, version } = Route.useLoaderData()
  // beforeLoad has let only a section's name through.
  const section = Route.useParams().section as SettingsSection | undefined
  const [settings, setSettings] = useState<Settings>(initial)
  const stripRef = useRef<HTMLDivElement>(null)

  // Each section starts at its top: on a computer the router doesn't reset the pane.
  useEffect(() => {
    window.scrollTo(0, 0)
    document.getElementById('pane')?.scrollTo(0, 0)
  }, [section])

  // Open with the chosen palette in view, not scrolled off the right.
  useLayoutEffect(() => {
    const strip = stripRef.current
    const card = strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (strip && card) strip.scrollLeft = card.offsetLeft - strip.offsetLeft - 16
  }, [section])

  // Shown: the section named, else Profile on a computer and the list on a phone.
  const shows = (id: SettingsSection) =>
    section === id ? '' : !section && id === 'profile' ? 'hidden md:block' : 'hidden'

  // Apply at once, then save; the root reloads the settings and renders the same attributes.
  const change = async (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }))
    if (patch.style) document.documentElement.dataset.style = patch.style
    if (patch.palette) document.documentElement.dataset.palette = patch.palette
    if (patch.mode) document.documentElement.dataset.mode = patch.mode
    await updateSettings({ data: patch })
    router.invalidate()
  }

  return (
    <div>
      <PaneHeader title="Settings" />
      <div className="px-4 py-6 md:px-8">
        {!section && <SectionList />}
        <Profile settings={settings} change={change} className={shows('profile')} />

        <section id="appearance" className={cn('space-y-6', shows('appearance'))}>
          <div>
            <h3 className="text-base font-semibold">Appearance</h3>
            <p className="text-sm text-muted-foreground">Saved in Nocha, so every device uses the same palette.</p>
          </div>

          {STYLES.length > 1 && (
            <div className="space-y-3">
              <div className="text-sm font-medium">Style</div>
              <ToggleGroup
                type="single"
                variant="outline"
                value={settings.style}
                onValueChange={(v) => v && change({ style: v as Style })}
                spacing={1}
                className="flex-wrap"
              >
                {STYLES.map((x) => (
                  <ToggleGroupItem key={x.id} value={x.id} title={x.description} className="px-3">
                    {x.name}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          )}

          <div className="space-y-3">
            <div className="text-sm font-medium">Palette</div>
            {/* A phone: one row that scrolls sideways, out to the screen's edge so the next card peeks in.
                A wide screen: a grid, all in view. */}
            <div
              ref={stripRef}
              className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] md:overflow-visible md:px-0"
            >
              {PALETTES.map((p) => {
                const selected = settings.palette === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => change({ palette: p.id })}
                    className={cn(
                      'flex w-40 shrink-0 snap-start flex-col rounded-xl md:w-auto border bg-card p-2 text-left sm:w-48 transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      selected && 'border-primary ring-1 ring-primary',
                    )}
                  >
                    <PalettePreview palette={p.id} />
                    <div className="flex items-center justify-between px-1 pt-2.5 pb-0.5">
                      <div>
                        <div className="text-sm font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.description}</div>
                      </div>
                      {selected && <Check className="size-4 shrink-0 text-primary" />}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-sm font-medium">Mode</div>
            <ToggleGroup
              type="single"
              variant="outline"
              value={settings.mode}
              // Radix sends '' when the selected item is clicked again: keep the current mode.
              onValueChange={(v) => v && change({ mode: v as Mode })}
            >
              {MODES.map((m) => {
                const Icon = MODE_ICONS[m.id]
                return (
                  <ToggleGroupItem key={m.id} value={m.id} className="gap-1.5 px-3">
                    <Icon className="size-4" />
                    {m.name}
                  </ToggleGroupItem>
                )
              })}
            </ToggleGroup>
            <p className="text-xs text-muted-foreground">System follows each device's own light or dark setting.</p>
          </div>
        </section>

        <TabOrder settings={settings} change={change} className={cn('mt-10', shows('appearance'))} />

        <section id="notes" className={cn('space-y-4', shows('notes'))}>
          <h3 className="text-base font-semibold">Notes</h3>
          {section === 'notes' && <NotesSetup />}
          <TidyTodosChoice settings={settings} change={change} />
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

        <section id="phone" className={cn('space-y-4', shows('phone'))}>
          <div>
            <h3 className="text-base font-semibold">Phone & devices</h3>
            <p className="text-sm text-muted-foreground">
              Open Nocha on your other devices, and send things to it.
            </p>
          </div>
          <PhoneAccess />
          <div className="space-y-3 pt-3">
            <div>
              <div className="text-sm font-medium">Sharing to Nocha</div>
              <p className="text-sm text-muted-foreground">What you share opens in Nocha with this picked. A tap saves it.</p>
            </div>
            {(
              [
                ['shareLink', 'Links go to', SHARE_LINK],
                ['shareText', 'Text goes to', SHARE_TEXT],
              ] as const
            ).map(([key, label, choices]) => (
              <div key={key} className="flex flex-wrap items-center gap-3">
                <div className="w-24 text-sm">{label}</div>
                <ToggleGroup type="single" variant="outline" value={settings[key]} onValueChange={(v) => v && change({ [key]: v })}>
                  {choices.map((c) => (
                    <ToggleGroupItem key={c.id} value={c.id} className="px-3">
                      {c.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            ))}
          </div>
          {section === 'phone' && (
            <div className="max-w-lg divide-y rounded-lg border text-sm">
              <HowTo title="From an iPhone">
                <ShareShortcut />
              </HowTo>
              <HowTo title="From Android">
                <p>Install Nocha from Chrome. It’s then in the share sheet.</p>
              </HowTo>
              <HowTo title="From a computer">
                <Bookmarklet />
              </HowTo>
            </div>
          )}
        </section>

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

/** Which Nocha is running: the version bin/nocha update built (server/version.server.ts), not the git checkout. */
function About({ version: v, className }: { version: NochaVersion | null; className?: string }) {
  // Exactly a release (bin/nocha's exact_release): its number says which commit it is.
  const isRelease = !!v?.fromRelease && /^v\d+\.\d+\.\d+$/.test(v.version)
  return (
    <section id="about" className={cn('space-y-2', className)}>
      <h3 className="text-base font-semibold">About</h3>
      <p className="text-sm">
        <Link to="/help" className="text-primary underline">
          Help: every feature, explained
        </Link>
        <span className="text-muted-foreground"> · or ⌘/Ctrl+/ for the keyboard shortcuts</span>
      </p>
      {!v ? (
        <p className="text-sm text-muted-foreground">The version isn’t known: no stamp from bin/nocha update and no git.</p>
      ) : (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Version</dt>
            <dd className="font-mono text-xs leading-5 break-all">
              {isRelease ? v.version : !v.fromRelease ? 'dev (not deployed)' : v.release ? `${v.release} + unreleased changes` : 'unreleased'}{' '}
              <Link to="/settings/{-$section}" params={{ section: 'updates' }} className="font-sans text-primary underline">
                Check for updates
              </Link>
            </dd>
            {!isRelease && (
              <>
                <dt className="text-muted-foreground">Commit</dt>
                <dd className="min-w-0">
                  <span className="font-mono text-xs">{v.commit.slice(0, 7)}</span> {v.subject}
                  <div className="text-xs text-muted-foreground">{v.committedAt}</div>
                </dd>
              </>
            )}
            {v.fromRelease && (
              <>
                <dt className="text-muted-foreground">Deployed</dt>
                <dd>{v.builtAt ?? '—'}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Running since</dt>
            <dd>{v.startedAt}</dd>
          </dl>
          {v.dirty.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">
                {v.fromRelease ? 'Built with' : 'With'} {v.dirty.length} {v.dirty.length === 1 ? 'change' : 'changes'} not committed
              </summary>
              <ul className="mt-1 space-y-0.5 pl-4 font-mono">
                {v.dirty.map((f) => (
                  <li key={f} className="break-all">{f}</li>
                ))}
              </ul>
            </details>
          )}
          {v.fromRelease && !!v.notLive && (
            <p className="text-xs text-muted-foreground">
              {v.notLive} {v.notLive === 1 ? 'commit' : 'commits'} to Nocha here since this one, not live yet: bin/nocha deploy puts them in.
            </p>
          )}
        </>
      )}
    </section>
  )
}

const QUICK_EMOJI = ['🙂', '😎', '🧗', '🦊', '🐻', '🌵', '🔥', '⭐️', '🚀', '🎧']

/** My name and avatar on my posts; saving renames my earlier posts too (functions/settings.ts updateSettings). */
function Profile({ settings, change, className }: { settings: Settings; change: (patch: Partial<Settings>) => Promise<void>; className?: string }) {
  const [name, setName] = useState(settings.name)
  const [emoji, setEmoji] = useState(settings.emoji)
  const save = async (patch: Partial<Settings>) => {
    try {
      await change(patch)
    } catch (e) {
      failed(e, "Couldn't save")
      setName(settings.name)
      setEmoji(settings.emoji)
    }
  }
  const saveName = () => {
    const n = name.trim()
    if (!n) return setName(settings.name)
    setName(n)
    // The one it comes with can be kept too: saved, it's chosen (Finish setting up).
    if (n !== settings.name || n === DEFAULT_SETTINGS.name) void save({ name: n })
  }
  const pickEmoji = (raw: string) => {
    // Typing after the emoji that's there replaces it: keep the newest one.
    const segs = [...new Intl.Segmenter().segment(raw.trim())].map((x) => x.segment)
    const e = segs.at(-1) ?? ''
    if (!e || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e)) return setEmoji(raw.trim() ? emoji : settings.emoji)
    setEmoji(e)
    if (e !== settings.emoji) void save({ emoji: firstGrapheme(e) })
  }
  return (
    <section id="profile" className={cn('space-y-6', className)}>
      <div>
        <h3 className="text-base font-semibold">Profile</h3>
        <p className="text-sm text-muted-foreground">How your posts are signed, the ones already there too.</p>
      </div>
      <div className="flex max-w-md items-center gap-3 rounded-lg border bg-card p-3">
        <IconTile icon={emoji} />
        <div className="min-w-0 text-sm">
          <div className="truncate font-semibold">{name.trim() || settings.name}</div>
          <div className="text-muted-foreground">How your posts look</div>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,24rem)_auto]">
        <label className="space-y-1.5">
          <div className="text-sm font-medium">Name</div>
          <input
            className="field h-9 w-full px-3 text-sm"
            value={name}
            maxLength={MAX_NAME}
            autoComplete="name"
            onChange={(e) => setName(e.target.value.replace(/[\r\n]/g, ''))}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        <label className="space-y-1.5">
          <div className="text-sm font-medium">Emoji</div>
          <input
            className="field h-9 w-20 px-3 text-center text-lg"
            value={emoji}
            aria-label="Emoji"
            onChange={(e) => pickEmoji(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_EMOJI.map((e) => (
          <button
            key={e}
            type="button"
            aria-pressed={emoji === e}
            onClick={() => pickEmoji(e)}
            className={cn(
              'grid size-9 place-items-center rounded-md border text-lg transition-colors hover:bg-accent',
              emoji === e && 'border-primary ring-1 ring-primary',
            )}
          >
            {e}
          </button>
        ))}
      </div>
    </section>
  )
}

const TAB_ICONS: Record<TabId, React.ReactNode> = {
  home: <House />,
  agents: <Bot />,
  calendar: <CalendarDays />,
  todo: <ListTodo />,
  later: <BookOpen />,
  search: <Search />,
}

/** The order of the rail and the phone's tab bar (components/NavRail.tsx); a sideways swipe follows it. */
function TabOrder({ settings, change, className }: { settings: Settings; change: (patch: Partial<Settings>) => Promise<void>; className?: string }) {
  const items = useMemo(
    () => tabsOf(settings).map((t) => ({ id: t.id, label: t.name, icon: TAB_ICONS[t.id] })),
    [settings],
  )
  const move = async (ids: string[]) => {
    try {
      await change({ tabOrder: ids.join(',') })
    } catch (e) {
      failed(e, "Couldn't save the order")
    }
  }
  return (
    <section className={cn('space-y-3', className)}>
      <div>
        <div className="text-sm font-medium">Tab bar</div>
        <p className="text-sm text-muted-foreground">
          Drag to reorder: the bar along the bottom on a phone, the rail on a computer, and swiping between tabs all follow it. The phone’s bar
          shows the first {PHONE_TABS}; the rest are in the switcher (and the rail).
        </p>
      </div>
      <div className="max-w-md">
        <ReorderList items={items} onMove={move} look="card" />
      </div>
      <p className="text-xs text-muted-foreground">
        Tap the tab you’re on to go back to the top. At the top already: Calendar goes to today, Search opens the keyboard.
      </p>
    </section>
  )
}

/** Phone, no section named: the sections, each a page of its own (a computer has them in the side panel). */
function SectionList() {
  return (
    <nav aria-label="Settings" className="-mx-4 space-y-6 md:hidden">
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.id}>
          <div className="px-4 pb-1.5 text-sm text-muted-foreground">{g.name}</div>
          <div className="divide-y border-y">
            {SETTINGS_SECTIONS.filter((x) => x.group === g.id).map((x) => {
              const Icon = SECTION_ICONS[x.id]
              return (
                <Link key={x.id} to="/settings/{-$section}" params={{ section: x.id }} className="flex items-center gap-3 px-4 py-3 active:bg-accent">
                  <Icon className="size-5 text-muted-foreground" />
                  <span className="flex-1">{x.name}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}

/** Daily notes' to-dos at the note's end (server/tidy-todos.server.ts). */
function TidyTodosChoice({ settings, change }: { settings: Settings; change: (patch: Partial<Settings>) => Promise<void> }) {
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-(--primary)"
          checked={settings.tidyTodos === 'on'}
          onChange={(e) => change({ tidyTodos: e.target.checked ? 'on' : 'off' })}
        />
        Keep to-dos at the bottom of daily notes
      </label>
      <p className="pl-6 text-xs text-muted-foreground">
        A few minutes after you stop using a daily note, its open to-dos move under “To do” (dated ones first) and the ticked ones under “Done”, at the
        end. Your words stay as you wrote them.
      </p>
    </div>
  )
}

/** How long before a timed to-do starts it notifies (server/todo-alerts.server.ts); a to-do's own 🔔 wins. */
function TodoReminders({ settings, change }: { settings: Settings; change: (patch: Partial<Settings>) => Promise<void> }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1 text-sm font-medium">
        Timed to-dos notify
        <Select
          label="Timed to-dos notify"
          className="border"
          value={settings.todoRemind}
          onChange={(v) => change({ todoRemind: v })}
          options={TODO_REMIND_CHOICES.map((c) => ({
            value: c,
            label: c === 'off' ? 'Never' : c === '0' ? 'When they start' : `${remindLabel(Number(c))} before`,
          }))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        For to-dos with a time (📅 day and time). Each to-do can have its own in its editor. All-day to-dos don’t notify; quiet hours
        don’t hold these back.
      </p>
    </div>
  )
}

/** No pushes for new posts between two times (server/push.server.ts); #alerts and reminders still come. */
function QuietHours({ settings, change }: { settings: Settings; change: (patch: Partial<Settings>) => Promise<void> }) {
  const on = !!(settings.quietFrom && settings.quietTo)
  // Every half hour, and the time set when it's off that grid.
  const times = (now: string) => {
    const all = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
    return (all.includes(now) ? all : [...all, now].sort()).map((t) => ({ value: t, label: t }))
  }
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-(--primary)"
          checked={on}
          onChange={(e) => change(e.target.checked ? { quietFrom: '22:00', quietTo: '07:00' } : { quietFrom: '', quietTo: '' })}
        />
        Quiet hours
      </label>
      {on && (
        <div className="flex items-center gap-2 pl-6 text-sm">
          From
          <Select label="Quiet from" className="border" value={settings.quietFrom} onChange={(v) => change({ quietFrom: v })} options={times(settings.quietFrom)} />
          to
          <Select label="Quiet until" className="border" value={settings.quietTo} onChange={(v) => change({ quietTo: v })} options={times(settings.quietTo)} />
        </div>
      )}
      <p className="pl-6 text-xs text-muted-foreground">
        New posts wait, unread, until morning. #alerts, reminders and timed to-dos still come through. In Nocha computer’s time.
      </p>
    </div>
  )
}

const rootApi = getRouteApi('__root__')

/** Every channel that doesn't notify (muted, or 🔔 off), to turn back on from one place. */
function SilencedChannels() {
  const router = useRouter()
  const channels = rootApi.useLoaderData({ select: (d) => d.channels }) as ChannelSummary[]
  const silenced = channels.filter((c) => c.muted || !c.push)
  const flag = async (c: ChannelSummary, f: 'muted' | 'push', on: boolean) => {
    try {
      await setChannelFlag({ data: { channelId: c.id, flag: f, on } })
    } catch (e) {
      failed(e, "Couldn't update the channel")
      return
    }
    router.invalidate()
  }
  return (
    <div className="space-y-1">
      <div className="text-sm font-medium">Channels that don’t notify</div>
      {silenced.length === 0 ? (
        <p className="text-sm text-muted-foreground">None: every channel sends notifications.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {silenced.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="shrink-0" aria-hidden>
                {c.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate">{c.name}</div>
                <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                  {c.muted ? <VolumeX className="size-3" /> : <BellOff className="size-3" />}
                  {c.muted ? (c.push ? 'Muted' : 'Muted, notifications off') : 'Notifications off'}
                </div>
              </div>
              {c.muted && (
                <Button variant="ghost" size="sm" onClick={() => flag(c, 'muted', false)}>
                  Unmute
                </Button>
              )}
              {!c.push && (
                <Button variant="ghost" size="sm" onClick={() => flag(c, 'push', true)}>
                  Turn on
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A tiny Nocha drawn in the palette's own colours, in the current mode. */
function PalettePreview({ palette }: { palette: string }) {
  return (
    <div data-palette={palette} className="flex h-20 overflow-hidden rounded-lg border bg-background" aria-hidden>
      <div className="sidebar-scope sidebar-preview w-2/5 space-y-1.5 p-2">
        <div className="h-1.5 w-2/3 rounded-full bg-foreground/70" />
        <div className="flex items-center gap-1 rounded bg-sidebar-accent p-1">
          <div className="h-1.5 flex-1 rounded-full bg-foreground/50" />
          <div className="size-2 rounded-full bg-unread" />
        </div>
        <div className="h-1.5 w-4/5 rounded-full bg-muted-foreground/40" />
      </div>
      <div className="flex-1 space-y-1.5 p-2">
        <div className="h-1.5 w-1/2 rounded-full bg-foreground/70" />
        <div className="h-1.5 w-full rounded-full bg-muted-foreground/30" />
        <div className="h-1.5 w-4/5 rounded-full bg-muted-foreground/30" />
        <div className="mt-2.5 h-3 w-10 rounded-full bg-primary" />
      </div>
    </div>
  )
}
