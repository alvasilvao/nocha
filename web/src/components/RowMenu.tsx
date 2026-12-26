// The menu of a row: a long-press on a phone opens it in a sheet from the bottom, a right-click opens it at the
// pointer. Every row and heading of the side panel has one, as notes and folders do on their pages (note-actions.tsx).
import { Ellipsis, ExternalLink, Link2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { Button } from '#/components/ui/button'
import { useLongPress } from '#/hooks/use-long-press'
import { isStandalone } from '#/lib/viewport'

type Row<T> = (ref: React.RefObject<T | null>, menuOpen: boolean, more: React.ReactNode) => React.ReactNode

/**
 * The tap that ends a long-press is swallowed (useLongPress), so it doesn't also open the note or fold the
 * folder. The row gets the ref, and data-menu while its menu is open; `more` is a ⋯ button that opens the same
 * menu, for a row with room for it.
 */
export function RowMenu<T extends HTMLElement>({ model, children }: { model: MenuModel; children: Row<T> }) {
  return <Menu<T> modelOf={() => model} title={model.title}>{children}</Menu>
}

/** A row that opens a page (its ref is the link's): `actions` of its own, then what the browser's menu, which this one replaces, had for it. */
export function PageMenu({ title, actions = [], children }: { title: string; actions?: MenuAction[]; children: Row<HTMLAnchorElement> }) {
  return <Menu<HTMLAnchorElement> modelOf={(link) => ({ title, actions: [...actions, ...linkActions(link)], remind: null })} title={title}>{children}</Menu>
}

const linkActions = (link: HTMLAnchorElement | null): MenuAction[] => {
  if (!link) return []
  const { href } = link
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href)
      toast('Link copied')
    } catch {
      toast.error('Couldn’t copy the link')
    }
  }
  return [
    // The app from the Home Screen has no tabs.
    ...(isStandalone() ? [] : [{ label: 'Open in new tab', icon: <ExternalLink />, onSelect: () => void window.open(href, '_blank', 'noopener') }]),
    { label: 'Copy link', icon: <Link2 />, onSelect: () => void copy() },
  ]
}

function Menu<T extends HTMLElement>({ title, modelOf, children }: { title: string; modelOf: (row: T | null) => MenuModel; children: Row<T> }) {
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<T>((_link, _target, at) => setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet'))
  // "Remind me" picked from the menu at the pointer, which closes as this opens.
  const [remind, setRemind] = useState(false)
  const model = modelOf(ref.current)
  return (
    <>
      {children(
        ref,
        menu !== null || remind,
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Actions for ${title}`}
          title="Actions"
          className="shrink-0 text-muted-foreground"
          onClick={(e) => {
            const at = e.currentTarget.getBoundingClientRect()
            setMenu(matchMedia('(pointer: coarse)').matches ? 'sheet' : { x: at.left, y: at.bottom })
          }}
        >
          <Ellipsis />
        </Button>,
      )}
      <MessageSheet
        model={model}
        open={menu === 'sheet' || remind}
        view={remind ? 'remind' : 'main'}
        onClose={() => {
          setMenu(null)
          setRemind(false)
        }}
      />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => setRemind(true)} />}
    </>
  )
}
