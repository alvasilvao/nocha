// You: your emoji, a tap opens your menu (who you are, then your settings). The right of the
// phone's header band; the foot of the rail on a computer. The logo's menu (NochaMenu) is the app's:
// Welcome, About, Help. A hosted Nocha would put its account and sign-out here.
import { Link, useLoaderData } from '@tanstack/react-router'
import { Settings } from 'lucide-react'
import { IconTile } from '#/components/IconTile'
import { SECTION_ICONS } from '#/components/NochaMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { SETTINGS_SECTIONS } from '#/lib/settings'
import { cn } from '#/lib/utils'

// Roomier rows on a phone, for a finger.
const item = 'py-2.5 md:py-1.5'

/** Settings' sections that are yours: Profile is the menu's head, About is in the logo's menu. */
const YOURS = SETTINGS_SECTIONS.filter((x) => x.id !== 'profile' && x.id !== 'about')

export function ProfileMenu({ rail = false, className }: { rail?: boolean; className?: string }) {
  const me = useLoaderData({ from: '__root__', select: (d) => ({ name: d.settings.name, emoji: d.settings.emoji }) })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={me.name}
        aria-label={`${me.name}: profile and settings`}
        className={cn('rounded-lg outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring', className)}
      >
        <IconTile icon={me.emoji} size={rail ? 'md' : 'sm'} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={rail ? 'start' : 'end'} side={rail ? 'right' : 'bottom'} className="w-56">
        <DropdownMenuItem asChild className="py-2">
          <Link to="/settings" search={{ section: 'profile' }}>
            <IconTile icon={me.emoji} />
            <div className="min-w-0">
              <div className="truncate font-semibold">{me.name}</div>
              <div className="text-xs text-muted-foreground">Profile</div>
            </div>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {YOURS.map((x) => {
          const Icon = SECTION_ICONS[x.id]
          return (
            <DropdownMenuItem key={x.id} asChild className={item}>
              <Link to="/settings" search={{ section: x.id }}>
                <Icon />
                {x.name}
              </Link>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={item}>
          <Link to="/settings">
            <Settings />
            All settings
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
