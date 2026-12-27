// An agent's, a job's or a channel's icon: its emoji, or for Nocha, the default agent, the app's own icon in the chosen
// palette. What's stored is an emoji either way (NOCHA_ICON, lib/dm.ts): notifications and notes, which hold only text, show that.
import { createContext, useContext } from 'react'
import { NOCHA_ICON } from '#/lib/dm'
import { iconUrl } from '#/lib/icon-version'
import type { Palette } from '#/lib/settings'
import { cn } from '#/lib/utils'

/** The palette chosen, given by the root layout. */
export const PaletteContext = createContext<Palette>('cobalt')

/** As big as an emoji would be there, or as `className` says. */
export function AgentIcon({ icon, className = 'size-[1.2em]' }: { icon?: string | null; className?: string }) {
  const palette = useContext(PaletteContext)
  if (icon !== NOCHA_ICON) return <>{icon}</>
  return <img src={iconUrl(`/icons/icon-${palette}.svg`)} alt="" draggable={false} className={cn('inline-block shrink-0 rounded-[22%] align-[-0.2em]', className)} />
}

/** Words that may start with an icon, as a menu's title: "🎓 Tutor". */
export const WithIcon = ({ text }: { text: string }) =>
  text.startsWith(`${NOCHA_ICON} `) ? (
    <>
      <AgentIcon icon={NOCHA_ICON} />
      {text.slice(NOCHA_ICON.length)}
    </>
  ) : (
    <>{text}</>
  )
