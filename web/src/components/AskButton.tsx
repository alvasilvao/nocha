// Ask Nocha, on a note: a new thread about it, beside it (components/ThreadSidePane.tsx). Not there when nothing answers here.
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { MessageCircle } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { useAssistant } from '#/hooks/use-assistant'
import { linkable, openThreadBeside } from '#/lib/ask-note'
import { NEW_THREAD } from '#/lib/channel-link'
import { cn } from '#/lib/utils'

export function AskButton({ onClick, iconOnly }: { onClick: () => void; iconOnly?: boolean }) {
  const runner = useLoaderData({ from: '__root__', select: (d) => d.runner ?? false })
  const words = `Ask ${useAssistant().label}`
  if (!runner) return null
  return (
    <Button size="sm" variant="ghost" onClick={onClick} title={`${words} about this note`} aria-label={`${words} about this note`} className="shrink-0 text-muted-foreground max-lg:px-2">
      <MessageCircle className="size-4" />
      <span className={cn(iconOnly ? 'hidden' : 'max-lg:hidden')}>{words}</span>
    </Button>
  )
}

/** On the note's own page. */
export function AskAboutNote({ noteId }: { noteId: string }) {
  const router = useRouter()
  return linkable(noteId) ? <AskButton onClick={() => openThreadBeside(router, NEW_THREAD)} /> : null
}
