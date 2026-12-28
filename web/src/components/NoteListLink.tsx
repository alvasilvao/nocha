// A note in a list of notes. On a computer a click opens it beside the list, a double-click in full
// (lib/note-list.ts). On a phone, or for a new tab (⌘/Ctrl-click), it's the plain link: a post in its channel, else the note's page.
import { Link, useRouter } from '@tanstack/react-router'
import { useOpenNote } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { openFull } from '#/lib/note-list'
import { noteLink } from '#/lib/note-place'
import { isWide } from '#/lib/viewport'

/** How long after a click the second one of a double-click still counts. */
const DOUBLE_MS = 600

export function NoteListLink({ ref, id, post, className, children, ...rest }: { ref?: React.Ref<HTMLAnchorElement>; id: string; post?: Parameters<typeof noteLink>[1]; className?: string; children: React.ReactNode; 'data-row'?: boolean; 'data-menu'?: string }) {
  const router = useRouter()
  const open = useOpenNote()
  const onClick = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !isWide()) return
    e.preventDefault()
    const slug = noteSlug(id)
    open(slug, e)
    // From the keyboard (Enter) there's no second click.
    if (!e.detail) return
    // Heard on the whole page: the list makes room for the note, so the second click may not land on this row.
    const second = (c: MouseEvent) => {
      if (c.detail < 2) return
      c.preventDefault()
      c.stopPropagation()
      stop()
      window.getSelection()?.removeAllRanges()
      const full = () => void openFull(router, slug)
      // Once the note shows beside the list: only then does Back know how far down the list was.
      if (router.state.status !== 'pending') return full()
      const off = router.subscribe('onRendered', () => {
        off()
        full()
      })
    }
    const stop = () => document.removeEventListener('click', second, true)
    document.addEventListener('click', second, true)
    setTimeout(stop, DOUBLE_MS)
  }
  return (
    <Link ref={ref} {...noteLink(id, post)} onClick={onClick} className={className} {...rest}>
      {children}
    </Link>
  )
}
