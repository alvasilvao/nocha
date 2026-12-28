// The lines of a link's menu, the same wherever the link is: a post (messages/message-actions.tsx), a note or a saved
// article (NoteLinkMenu.tsx), a to-do (RowMenu.tsx). What the link is: lib/nocha-links.ts linkKind.
import { BookOpen, ExternalLink, Link2, Maximize2, TextSearch } from 'lucide-react'
import type { MenuAction } from '#/components/MessageMenu'
import { goToSection } from '#/hooks/use-open-note'
import { copy } from '#/lib/copy'
import { linkKind } from '#/lib/nocha-links'
import { changeReadLater, isSaved } from '#/lib/read-later'

export const domain = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

type Options = {
  /** Opens a page of Nocha as a click on the link would. */
  openPage: (href: string) => void
  /** The post it's in. */
  messageId?: number
  /** The link itself, when it's one to a section of the article it's in. */
  section?: Element
}

/** `group`: its name, over its lines. Null for a link that opens nothing (javascript:). */
export function linkMenu(href: string, { openPage, messageId, section }: Options): { group: string; subtitle?: string; actions: MenuAction[] } | null {
  const kind = linkKind(href)
  if (!kind) return null
  const address = kind === 'mail' ? href.slice('mailto:'.length).split('?')[0] : href
  const group = kind === 'website' ? domain(href) : address
  const visit = () => void window.open(href, '_blank', 'noopener,noreferrer')
  const copyIt = { label: kind === 'mail' ? 'Copy email address' : 'Copy link address', icon: <Link2 />, group, onSelect: () => void copy(href.startsWith('/') ? location.origin + href : address, kind === 'mail' ? 'Address' : 'Link') }
  if (section)
    return {
      group,
      subtitle: href,
      actions: [{ label: 'Go to the section', icon: <TextSearch />, group, onSelect: () => void goToSection(section) }, { label: 'Open on the website', icon: <ExternalLink />, group, onSelect: visit }, copyIt],
    }
  if (kind === 'mail') return { group, actions: [{ label: 'Write an email', icon: <ExternalLink />, group, onSelect: visit }, copyIt] }
  if (kind !== 'website') return { group, actions: [{ label: 'Open link', icon: <Maximize2 />, group, onSelect: () => openPage(href) }, copyIt] }
  const saved = isSaved(href)
  return {
    group,
    subtitle: href,
    actions: [
      { label: 'Open link', icon: <ExternalLink />, group, onSelect: visit },
      { label: saved ? 'Remove from Read later' : 'Save to Read later', icon: <BookOpen />, group, onSelect: () => void changeReadLater(href, !saved, messageId) },
      copyIt,
    ],
  }
}
