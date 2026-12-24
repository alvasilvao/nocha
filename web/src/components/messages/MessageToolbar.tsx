import { Copy, ListChecks, ListTodo, MessageSquare, MoreHorizontal, SmilePlus } from 'lucide-react'
import { MenuItems, QUICK_REACTIONS } from '#/components/MessageMenu'
import type { MenuAction, MenuView } from '#/components/MessageMenu'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** On a wide screen, over a message's top-right corner on hover: react, reply, To-do, copy, ⋯ (its menu). */
export function MessageToolbar({
  reactions,
  onReact,
  onReply,
  todo,
  onTodo,
  onCopy,
  actions,
  onView,
}: {
  reactions: string[]
  onReact: (emoji: string) => void
  onReply?: () => void
  todo: boolean
  onTodo: () => void
  onCopy: () => void
  actions: MenuAction[]
  /** Opens the menu's sheet at one of its views. */
  onView: (v: MenuView) => void
}) {
  const ui = useParts()
  const tool = ui.messageTool
  return (
    <div className={ui.messageToolbar}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={tool} title="React" aria-label="React">
            <SmilePlus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="flex min-w-0 items-center gap-0.5 p-1">
          {QUICK_REACTIONS.map((e) => (
            <DropdownMenuItem
              key={e}
              onSelect={() => onReact(e)}
              aria-label={`React ${e}`}
              className={cn('size-8 justify-center p-0 text-lg', reactions.includes(e) && 'bg-primary/15')}
            >
              {e}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => onView('emoji')} aria-label="More reactions" className="size-8 justify-center p-0">
            <MoreHorizontal />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {onReply && (
        <Button variant="ghost" size="icon" className={tool} title="Reply in thread" aria-label="Reply in thread" onClick={onReply}>
          <MessageSquare />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className={cn(tool, todo && 'text-success hover:text-success')}
        title={todo ? 'Remove from To-do' : 'Add to To-do'}
        aria-label={todo ? 'Remove from To-do' : 'Add to To-do'}
        onClick={onTodo}
      >
        {todo ? <ListChecks /> : <ListTodo />}
      </Button>
      <Button variant="ghost" size="icon" className={tool} title="Copy text" aria-label="Copy text" onClick={onCopy}>
        <Copy />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={tool} title="More" aria-label="More">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <MenuItems actions={actions} onSelect={(a) => (a.remind ? onView('remind') : a.onSelect())} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
