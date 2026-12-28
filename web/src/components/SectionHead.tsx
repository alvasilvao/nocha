// A heading of the side panel ("Starred", "Channels"): its name folds the rows away, and has a menu (a right-click
// or a long-press); beside it, Edit order (drag handles on each row) and, while editing, Done.
import { ArrowUpDown, ChevronRight } from 'lucide-react'
import type { MenuAction } from '#/components/MessageMenu'
import { RowMenu } from '#/components/RowMenu'
import { rowMenuLook, sectionArrow, sectionTrigger } from '#/components/sidebar-styles'
import { Button } from '#/components/ui/button'
import { CollapsibleTrigger } from '#/components/ui/collapsible'
import { cn } from '#/lib/utils'

/** `onEdit`: only where there's an order to edit. `actions`: its menu's, after Edit order. `drag`: its name drags the list (panel-drag.tsx). */
export function SectionHead({ name, editing = false, onEdit, actions, drag }: { name: string; editing?: boolean; onEdit?: (on: boolean) => void; actions: MenuAction[]; drag?: React.HTMLAttributes<HTMLButtonElement> & { draggable: true } }) {
  const order: MenuAction[] = onEdit ? [{ label: editing ? 'Done editing order' : 'Edit order', icon: <ArrowUpDown />, onSelect: () => onEdit(!editing) }] : []
  return (
    <div className="flex items-center pr-2">
      <RowMenu<HTMLButtonElement> model={{ title: name, actions: [...order, ...actions], remind: null }}>
        {(ref, menuOpen) => (
          <CollapsibleTrigger ref={ref} {...drag} data-menu={menuOpen ? '' : undefined} className={cn(sectionTrigger, rowMenuLook, 'flex-1')}>
            <ChevronRight className={sectionArrow} />
            {name}
          </CollapsibleTrigger>
        )}
      </RowMenu>
      {onEdit &&
        (editing ? (
          <Button size="sm" variant="ghost" className="mt-4 mb-0.5 font-semibold" onClick={() => onEdit(false)}>
            Done
          </Button>
        ) : (
          <Button
            size="icon-sm"
            variant="ghost"
            className="mt-4 mb-0.5 text-muted-foreground"
            title={`Edit order of ${name}`}
            aria-label={`Edit order of ${name}`}
            onClick={() => onEdit(true)}
          >
            <ArrowUpDown />
          </Button>
        ))}
    </div>
  )
}
