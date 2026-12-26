// A note's page: its ‹. Opened in full from a list (lib/note-list.ts), on a computer it says which, and goes back to it, the
// note beside it again; else it's Back as everywhere.
import { useHydrated, useLocation, useRouter } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { BackLink } from '#/components/PaneHeader'
import { overlayDepth } from '#/lib/overlay'

export function NoteListBack() {
  const router = useRouter()
  // History's state isn't on the server.
  const hydrated = useHydrated()
  const kept = useLocation({ select: (l) => l.state.list })
  const list = hydrated ? kept : undefined
  if (!list) return <BackLink label="Back" />
  return (
    <>
      <BackLink label="Back" className="lg:hidden" />
      <button
        type="button"
        title={`Back to ${list}`}
        // Over a note opened beside this one too.
        onClick={() => router.history.go(-(overlayDepth(router) + 1))}
        className="hidden h-8 max-w-48 shrink-0 items-center gap-0.5 rounded-md pr-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground lg:flex"
      >
        <ChevronLeft className="size-5 shrink-0" />
        <span className="truncate">{list}</span>
      </button>
    </>
  )
}
