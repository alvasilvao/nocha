// A side-panel list in "Edit order" mode (Starred, Channels): each row has a handle to drag it by, so
// the list itself still scrolls under a finger. With a keyboard: Tab to a handle, Space to pick it
// up, the arrows to move it, Space to drop. Each drop is saved at once (onMove with the new order).
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { cn } from '#/lib/utils'

export type ReorderItem = { id: string; label: string; icon: React.ReactNode; /** Before the handle: a switch. */ control?: React.ReactNode; /** Dimmed: in the list, but not shown where it's for. */ off?: boolean }

/** `card`: on a page (Settings) rather than in the side panel: bordered rows in the card's colour. */
type Look = 'panel' | 'card'

export function ReorderList({ items, onMove, look = 'panel' }: { items: ReorderItem[]; onMove: (ids: string[]) => void; look?: Look }) {
  // Shown in the order dragged at once, before the server's answer comes back.
  const [order, setOrder] = useState(() => items.map((i) => i.id))
  const byId = new Map(items.map((i) => [i.id, i]))
  // Something added or gone meanwhile (another device): kept in our order, new ones at the end.
  useEffect(() => {
    setOrder((prev) => {
      const ids = items.map((i) => i.id)
      const next = [...prev.filter((id) => ids.includes(id)), ...ids.filter((id) => !prev.includes(id))]
      return next.length === prev.length && next.every((id, i) => id === prev[i]) ? prev : next
    })
  }, [items])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const next = arrayMove(order, order.indexOf(String(active.id)), order.indexOf(String(over.id)))
    setOrder(next)
    onMove(next)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={order} strategy={verticalListSortingStrategy}>
        <ul className={cn('relative', look === 'card' && 'divide-y overflow-hidden rounded-xl border')} aria-label="Drag to reorder">
          {order.map((id) => {
            const item = byId.get(id)
            return item ? <Row key={id} item={item} look={look} /> : null
          })}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

function Row({ item, look }: { item: ReorderItem; look: Look }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        look === 'panel'
          ? cn(sidebarRow, 'mx-2 rounded-md bg-sidebar pl-[calc(0.75rem+var(--row-indent,0px))] text-muted-foreground')
          : 'h-12 bg-card pl-3 text-sm',
        'relative flex items-center gap-2.5 pr-1 select-none',
        isDragging && look === 'panel' && 'z-10 bg-[color-mix(in_oklch,var(--sidebar),white_14%)] text-foreground shadow-lg',
        isDragging && look === 'card' && 'z-10 rounded-md bg-accent shadow-lg',
      )}
    >
      <span className={cn(sidebarIcon, 'grid place-items-center opacity-80 [&_svg]:size-full', item.off && 'opacity-40')}>{item.icon}</span>
      <span className={cn('flex-1 truncate', item.off && 'text-muted-foreground')}>{item.label}</span>
      {item.control}
      {/* The handle: touch-none, so a drag from it moves the row rather than scrolling the list. */}
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Move ${item.label}`}
        className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
    </li>
  )
}
