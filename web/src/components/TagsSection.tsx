// Tags in Nocha's side panel (Home), under Notes: the top-level tags with how many notes have
// each (a nested tag's notes count for its parent: lib/tags.ts), a few at a time, and "All tags".
// Folds away like the other sections, remembered in the browser; starts folded.
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronRight, Hash } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { tagKey, tagPath } from '#/lib/tags'
import { cn } from '#/lib/utils'

const OPEN_KEY = 'tags-section-open'
const SHOWN = 8

const row = cn(
  sidebarRow,
  'group mx-2 flex items-center gap-1.5 rounded-md pr-2 pl-3 text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[current]:bg-sidebar-accent data-[current]:text-sidebar-accent-foreground',
)

export function TagsSection({ tags }: { tags: { tag: string; count: number }[] }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(localStorage.getItem(OPEN_KEY) === '1'), [])
  const fold = (on: boolean) => {
    setOpen(on)
    if (on) localStorage.setItem(OPEN_KEY, '1')
    else localStorage.removeItem(OPEN_KEY)
  }
  const here = decodeURIComponent(useLocation({ select: (l) => l.pathname }))
  const top = tags.filter((t) => !t.tag.includes('/')).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  if (tags.length === 0) return null
  return (
    <Collapsible open={open} onOpenChange={fold} asChild>
      <section aria-label="Tags" className="flex flex-col pb-4">
        <CollapsibleTrigger className={sectionTrigger}>
          <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
          Tags
        </CollapsibleTrigger>
        <CollapsibleContent>
          {top.slice(0, SHOWN).map((t) => (
            <Link
              key={t.tag}
              to="/tags/$"
              params={{ _splat: t.tag }}
              className={row}
              data-current={tagKey(here) === tagKey(decodeURIComponent(tagPath(t.tag))) ? '' : undefined}
            >
              <Hash className={cn(sidebarIcon, 'opacity-80')} />
              <span className="truncate">{t.tag}</span>
              <span className="ml-auto text-xs tabular-nums opacity-70">{t.count}</span>
            </Link>
          ))}
          <Link to="/tags" className={cn(row, 'text-sm')} data-current={here === '/tags' || here === '/tags/' ? '' : undefined}>
            {top.length > SHOWN ? `All ${tags.length} tags…` : 'All tags'}
          </Link>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
