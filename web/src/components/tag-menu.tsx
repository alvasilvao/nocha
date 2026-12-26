// A tag's menu (a long-press or a right-click): on the Tags page, a tag's page and in a note's text.
import { useRouter } from '@tanstack/react-router'
import { Copy, Search } from 'lucide-react'
import type { MenuAction } from '#/components/MessageMenu'
import { copy } from '#/lib/copy'

export function useTagActions() {
  const router = useRouter()
  return (tag: string): MenuAction[] => [
    { label: 'Search for it', hint: 'Messages too', icon: <Search />, onSelect: () => void router.navigate({ to: '/search', search: { q: `#${tag}` } }) },
    { label: 'Copy tag', icon: <Copy />, onSelect: () => void copy(`#${tag}`, 'Tag') },
  ]
}
