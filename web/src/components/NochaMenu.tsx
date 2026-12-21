// Nocha's logo and name, at the top of the side panel: a tap opens the app's menu (Welcome,
// About, Help). Your settings are in your own menu, your emoji (ProfileMenu).
import { Link, useLoaderData } from '@tanstack/react-router'
import { Bell, ChevronDown, CircleHelp, Hand, Info, Mic, PanelBottom, Palette, Smartphone, Sparkles, UserRound, Wrench } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { iconUrl } from '#/lib/icon-version'

export const SECTION_ICONS = { profile: UserRound, appearance: Palette, tabs: PanelBottom, notifications: Bell, phone: Smartphone, voice: Mic, claude: Sparkles, housekeeping: Wrench, about: Info }

// Roomier rows on a phone, for a finger.
const item = 'py-2.5 md:py-1.5'

export function NochaMenu() {
  const palette = useLoaderData({ from: '__root__', select: (d) => d.settings.palette })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring">
        {/* The app's own icon, in the chosen palette (as the tab and Home Screen icons: public/icons/). */}
        <img src={iconUrl(`/icons/icon-${palette}.svg`)} alt="" className="size-7 rounded-md" />
        Nocha
        <ChevronDown className="size-4 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuItem asChild className={item}>
          <Link to="/welcome">
            <Hand />
            Welcome
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <Link to="/settings" search={{ section: 'about' }}>
            <Info />
            About
          </Link>
        </DropdownMenuItem>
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
