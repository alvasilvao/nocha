// Nocha's logo and name, at the top of the side panel: a tap opens its menu
// (Schedule, then Settings and each of its sections, then Help). These used to be icons of their own in
// the rail (computer) and the header band (phone).
import { Link, useLoaderData } from '@tanstack/react-router'
import { AlarmClock, Bell, ChevronDown, CircleHelp, Hand, Info, Mic, PanelBottom, Palette, Settings, Sparkles, UserRound } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { SETTINGS_SECTIONS } from '#/lib/settings'
import { iconUrl } from '#/lib/icon-version'

export const SECTION_ICONS = { profile: UserRound, appearance: Palette, tabs: PanelBottom, notifications: Bell, voice: Mic, claude: Sparkles, about: Info }

// Roomier rows on a phone, for a finger.
const item = 'py-2.5 md:py-1.5'

export function NochaMenu() {
  const palette = useLoaderData({ from: '__root__', select: (d) => d.settings.palette })
  // Schedule only with a runner (nocha.toml's `reply`; ?? an offline copy from before it).
  const runner = useLoaderData({ from: '__root__', select: (d) => d.runner ?? true })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring">
        {/* The app's own icon, in the chosen palette (as the tab and Home Screen icons: public/icons/). */}
        <img src={iconUrl(`/icons/icon-${palette}.svg`)} alt="" className="size-7 rounded-md" />
        Nocha
        <ChevronDown className="size-4 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {runner && (
          <>
            <DropdownMenuItem asChild className={item}>
              <Link to="/schedule">
                <AlarmClock />
                Schedule
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild className={item}>
          <Link to="/welcome">
            <Hand />
            Welcome
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <Link to="/settings">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>
        {SETTINGS_SECTIONS.map((x) => {
          const Icon = SECTION_ICONS[x.id]
          return (
            <DropdownMenuItem key={x.id} asChild className={`${item} pl-4`}>
              <Link to="/settings" search={{ section: x.id }}>
                <Icon />
                {x.name}
              </Link>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={item}>
          <Link to="/help">
            <CircleHelp />
            Help
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
