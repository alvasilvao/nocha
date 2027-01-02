// Settings → Appearance: how Nocha looks, and its tabs: which, and in what order.
import { HomeMark } from '#/components/HomeMark'
import { JournalMark } from '#/components/JournalMark'
import { ProjectMark } from '#/components/ProjectMark'
import { AgentsMark, LaterMark } from '#/components/place-marks'
import { TodayMark } from '#/components/TodayMark'
import { TodoMark } from '#/components/TodoMark'
import { Group, Row, Section } from '#/components/settings/parts'
import { Check, Monitor, Moon, Search, Sun } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ReorderList } from '#/components/ReorderList'
import type { SettingsProps } from '#/components/settings/props'
import { Switch } from '#/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { MODES, PALETTES, STYLES, tabsOf, tabsOffOf } from '#/lib/settings'
import type { Mode, Style, TabId } from '#/lib/settings'
import { cn } from '#/lib/utils'

const MODE_ICONS: Record<Mode, React.ComponentType<{ className?: string }>> = { light: Sun, dark: Moon, system: Monitor }

/** The style, palette and mode, the same on every device. */
export function Appearance({ settings, change, className }: SettingsProps & { className?: string }) {
  const stripRef = useRef<HTMLDivElement>(null)

  // Open with the chosen palette in view, not scrolled off the right.
  useLayoutEffect(() => {
    const strip = stripRef.current
    const card = strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (strip && card) strip.scrollLeft = card.offsetLeft - strip.offsetLeft - 16
    // className: whether it's the section on screen.
  }, [className])

  return (
    <Section id="appearance" title="Appearance" about="Saved in Nocha, so every device looks the same." className={className}>
      {STYLES.length > 1 && (
        <Group title="Style" bare>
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
        </Group>
      )}

      <Group title="Palette" bare>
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
      </Group>

      <Group title="Light or dark" note="System follows each device’s own setting.">
        <Row label="Mode">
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
        </Row>
      </Group>

      <TabOrder settings={settings} change={change} />
    </Section>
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

const TAB_ICONS: Record<TabId, React.ReactNode> = {
  home: <HomeMark />,
  journal: <JournalMark />,
  projects: <ProjectMark />,
  agents: <AgentsMark />,
  calendar: <TodayMark />,
  todo: <TodoMark />,
  later: <LaterMark />,
  search: <Search />,
}

/** What's in, and the order of, the rail and the phone's tab bar (components/NavRail.tsx); a sideways swipe follows it. */
function TabOrder({ settings, change }: SettingsProps) {
  const items = useMemo(() => {
    const off = tabsOffOf(settings)
    return tabsOf(settings).map((t) => ({
      id: t.id,
      label: t.name,
      icon: TAB_ICONS[t.id],
      off: off.includes(t.id),
      // Home stays: on a phone everything else is reached from it.
      control: t.id !== 'home' && (
        <Switch
          aria-label={`Show ${t.name}`}
          checked={!off.includes(t.id)}
          onCheckedChange={(on) => void change({ tabsOff: (on ? off.filter((id) => id !== t.id) : [...off, t.id]).join(',') })}
        />
      ),
    }))
  }, [settings, change])
  // The list keeps the order it was dragged to: not saved, a new one, in the order before.
  const [refused, setRefused] = useState(0)
  const move = async (ids: string[]) => {
    if (!(await change({ tabOrder: ids.join(',') }))) setRefused((n) => n + 1)
  }
  return (
    <Group
      id="tab-bar"
      title="Tab bar"
      about="Turn off what you don’t use, and drag to reorder: the bar along the bottom on a phone, the rail on a computer, and swiping between tabs all follow it."
      note="Tap the tab you’re on to go back to the top. At the top already, Calendar goes to today. Journal goes to today at once, and Search opens the keyboard."
      bare
    >
      <ReorderList items={items} key={refused} onMove={(ids) => void move(ids)} look="card" />
    </Group>
  )
}
