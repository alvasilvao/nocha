// On a note's page, on a computer: the way out of full, the other half of the side pane's Open full
// (components/NoteSidePane.tsx). Back to the page it was beside, as that was; opened any other way, beside its folder's list.
import { useRouter } from '@tanstack/react-router'
import { Minimize2 } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { exitFull } from '#/lib/note-list'

export function ExitFull({ note, flush }: { note: { id: string; folder: string }; flush?: () => Promise<void> }) {
  const router = useRouter()
  const exit = async () => {
    await flush?.()
    exitFull(router, note)
  }
  return (
    <Button size="sm" variant="ghost" onClick={() => void exit()} title="Open beside the list" className="hidden shrink-0 text-muted-foreground lg:inline-flex">
      <Minimize2 className="size-3.5" /> Exit full
    </Button>
  )
}
