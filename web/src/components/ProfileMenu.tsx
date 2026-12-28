// You: your emoji, a tap opens your menu (who you are, how Nocha looks and reaches you, and signing out on
// a device that signed in with a passkey). The right of the phone's header band; the foot of the rail on
// a computer. The logo's menu (NochaMenu) is this Nocha's: its devices, Claude, voice, Help.
import { Link, useLoaderData } from '@tanstack/react-router'
import { ChartNoAxesColumn, LogOut } from 'lucide-react'
import { useState } from 'react'
import { IconTile } from '#/components/IconTile'
import { SectionItem } from '#/components/NochaMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { SETTINGS_SECTIONS } from '#/lib/settings'
import { failed } from '#/lib/notice'
import { cn } from '#/lib/utils'

/** Settings' sections that are yours; Profile is the menu's head. */
const YOURS = SETTINGS_SECTIONS.filter((x) => x.group === 'you' && x.id !== 'profile')

const signOut = async () => {
  try {
    const r = await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    if (!r.ok) throw new Error(`Nocha said ${r.status}`)
    location.assign('/login')
  } catch (e) {
    failed(e, "Couldn't sign out")
  }
}

export function ProfileMenu({ rail = false, className }: { rail?: boolean; className?: string }) {
  const me = useLoaderData({ from: '__root__', select: (d) => ({ name: d.settings.name, emoji: d.settings.emoji, signedIn: d.signedIn }) })
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      {/* A right-click opens it too, as on the rail's places. */}
      <DropdownMenuTrigger
        onContextMenu={(e) => {
          e.preventDefault()
          setOpen(true)
        }}
        title={me.name}
        aria-label={`${me.name}: your menu`}
        className={cn('rounded-lg outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring', className)}
      >
        {/* On a phone, between the two sizes: easy to tap, and it fits the band. */}
        <IconTile icon={me.emoji} className={rail ? undefined : 'size-8 text-lg'} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={rail ? 'start' : 'end'} side={rail ? 'right' : 'bottom'} className="w-56">
        <DropdownMenuItem asChild className="py-2">
          <Link to="/settings/{-$section}" params={{ section: 'profile' }}>
            <IconTile icon={me.emoji} />
            <div className="min-w-0">
              <div className="truncate font-semibold">{me.name}</div>
              <div className="text-xs text-muted-foreground">Profile</div>
            </div>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="py-2.5 md:py-1.5">
          <Link to="/activity/{-$day}">
            <ChartNoAxesColumn />
            Activity
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {YOURS.map((x) => (
          <SectionItem key={x.id} id={x.id} name={x.name} />
        ))}
        {me.signedIn && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="py-2.5 md:py-1.5" onSelect={() => void signOut()}>
              <LogOut />
              Sign out on this device
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
