// Nocha's logo and name, at the top of the side panel: a tap opens this Nocha's menu (its devices, Claude, voice, housekeeping; Welcome, Help, About). What's yours is in your emoji's (ProfileMenu).
import { Link, useLoaderData } from '@tanstack/react-router'
import { Bell, CalendarDays, ChartColumn, ChevronDown, CircleHelp, Info, Lightbulb, Mic, NotebookText, Palette, ScrollText, Smartphone, Sparkles, UserRound, Wrench } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { useState } from 'react'
import { iconUrl } from '#/lib/icon-version'
import { SETTINGS_SECTIONS } from '#/lib/settings'
import type { SettingsSection } from '#/lib/settings'

export const SECTION_ICONS = { profile: UserRound, appearance: Palette, notifications: Bell, notes: NotebookText, instructions: ScrollText, calendar: CalendarDays, phone: Smartphone, voice: Mic, ai: Sparkles, housekeeping: Wrench, stats: ChartColumn, welcome: Lightbulb, about: Info }

// Roomier rows on a phone, for a finger.
const item = 'py-2.5 md:py-1.5'

/** A section of Settings, as a row of a menu (this one, or yours). */
export function SectionItem({ id, name }: { id: SettingsSection; name: string }) {
  const Icon = SECTION_ICONS[id]
  return (
    <DropdownMenuItem asChild className={item}>
      <Link to="/settings/{-$section}" params={{ section: id }}>
        <Icon />
        {name}
      </Link>
    </DropdownMenuItem>
  )
}

/** How this Nocha runs; Welcome goes first, About last, with Help. */
const RUNS = SETTINGS_SECTIONS.filter((x) => x.group === 'nocha' && x.id !== 'about')

export function NochaMenu() {
  const palette = useLoaderData({ from: '__root__', select: (d) => d.settings.palette })
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      {/* A right-click opens it too, as on the panel's rows. */}
      <DropdownMenuTrigger
        onContextMenu={(e) => {
          e.preventDefault()
          setOpen(true)
        }}
        className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* The app's own icon, in the chosen palette (as the tab and Home Screen icons: public/icons/). */}
        <img src={iconUrl(`/icons/icon-${palette}.svg`)} alt="" className="size-7 rounded-md" />
        Nocha
        <ChevronDown className="size-4 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <SectionItem id="welcome" name="Welcome" />
        <DropdownMenuSeparator />
        {RUNS.map((x) => (
          <SectionItem key={x.id} id={x.id} name={x.name} />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={item}>
          <Link to="/help">
            <CircleHelp />
            Help
          </Link>
        </DropdownMenuItem>
        <SectionItem id="about" name="About" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
