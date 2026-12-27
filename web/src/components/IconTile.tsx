import { createContext, useContext, type CSSProperties } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { NOCHA_ICON } from '#/lib/dm'
import { hashHue } from '#/lib/avatar-hue'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** Each channel's stored hue by id (channels.hue), given by the root layout from the sidebar's channel list. */
export const HuesContext = createContext<ReadonlyMap<string, number>>(new Map())

/**
 * An emoji in a square (Nocha's own icon fills it, AgentIcon.tsx): author avatars and small channel tiles (sizes and corners: the style's tileMd, tileSm).
 * `seed` (a bot or channel id) tints the square with that id's own hue (.icon-tint in styles.css),
 * so bots are told apart at a glance; without it (me, page icons) it's the plain muted square.
 */
export function IconTile({ icon, size = 'md', seed, className }: { icon: string; size?: 'sm' | 'md'; seed?: string; className?: string }) {
  const hues = useContext(HuesContext)
  const ui = useParts()
  const hue = seed === undefined ? undefined : (hues.get(seed) ?? hashHue(seed))
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center',
        // Nocha's own has its square, and corners the tint would show through.
        icon !== NOCHA_ICON && (hue === undefined ? 'bg-muted' : 'icon-tint'),
        size === 'md' ? ui.tileMd : ui.tileSm,
        className,
      )}
      style={hue === undefined ? undefined : ({ '--tint-hue': hue } as CSSProperties)}
    >
      <AgentIcon icon={icon} className="size-full rounded-[inherit]" />
    </span>
  )
}
