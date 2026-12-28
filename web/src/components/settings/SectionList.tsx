import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { SECTION_ICONS } from '#/components/NochaMenu'
import { PageMenu, heldRow } from '#/components/RowMenu'
import { cn } from '#/lib/utils'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '#/lib/settings'

/** Phone, no section named: the sections, each a page of its own (a computer has them in the side panel). */
export function SectionList() {
  return (
    <nav aria-label="Settings" className="-mx-4 space-y-6 md:hidden">
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.id}>
          {g.name && <div className="px-4 pb-1.5 text-sm text-muted-foreground">{g.name}</div>}
          <div className="divide-y border-y">
            {SETTINGS_SECTIONS.filter((x) => x.group === g.id).map((x) => {
              const Icon = SECTION_ICONS[x.id]
              return (
                <PageMenu key={x.id} title={x.name}>
                {(ref, menuOpen) => (
                <Link ref={ref} data-menu={menuOpen ? '' : undefined} to="/settings/{-$section}" params={{ section: x.id }} className={cn(heldRow, 'flex items-center gap-3 px-4 py-3 active:bg-accent')}>
                  <Icon className="size-5 text-muted-foreground" />
                  <span className="flex-1">{x.name}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
                )}
                </PageMenu>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}
