// The menu of a row: a long-press on a phone opens it in a sheet from the bottom, a right-click opens it at the
// pointer. Every row and heading of the side panel has one, as notes and folders do on their pages (note-actions.tsx).
import { Ellipsis, ExternalLink, Link2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { linkMenu } from '#/components/link-actions'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { Button } from '#/components/ui/button'
import { useLongPress } from '#/hooks/use-long-press'
import { isStandalone } from '#/lib/viewport'

/** For a row with a menu: lit while held or with its menu open, and a finger on it selects no text. */
export const heldRow = 'max-md:select-none [-webkit-touch-callout:none] data-[menu]:bg-accent/50 data-[pressed]:bg-accent/50 has-[[data-pressed]]:bg-accent/50'

/** Where a menu is open: 'sheet' (a finger) or the point right-clicked (a mouse); null when closed. */
export type MenuAt = 'sheet' | { x: number; y: number } | null
export const menuAt = (at: { x: number; y: number; mouse: boolean }): MenuAt => (at.mouse ? { x: at.x, y: at.y } : 'sheet')

type Row<T> = (ref: React.RefObject<T | null>, menuOpen: boolean, more: React.ReactNode) => React.ReactNode

/**
 * The tap that ends a long-press is swallowed (useLongPress), so it doesn't also open the note or fold the
 * folder. The row gets the ref, and data-menu while its menu is open; `more` is a ⋯ button that opens the same
 * menu, for a row with room for it.
 */
export function RowMenu<T extends HTMLElement>({ model, onOpen, children }: { model: MenuModel; onOpen?: () => void; children: Row<T> }) {
  return <Menu<T> modelOf={() => model} title={model.title} onOpen={onOpen}>{children}</Menu>
}

/** A row that opens a page (its ref is the link's): `actions` of its own, then what the browser's menu, which this one replaces, had for it. */
export function PageMenu({ title, actions = [], children }: { title: string; actions?: MenuAction[]; children: Row<HTMLAnchorElement> }) {
  return <Menu<HTMLAnchorElement> modelOf={(link) => ({ title, actions: [...actions, ...linkActions(link)], remind: null })} title={title}>{children}</Menu>
}

const linkActions = (link: HTMLAnchorElement | null): MenuAction[] => (link ? hrefActions(link.href) : [])

/** What the browser's menu has for a link: a new tab, its address. */
export const hrefActions = (path: string): MenuAction[] => {
  const href = typeof location === 'undefined' ? path : new URL(path, location.href).href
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

/** The ⋯ button of a row or a page: its menu, under it. */
export function MoreButton({ name, onOpen }: { name: string; onOpen: (at: MenuAt) => void }) {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={`Actions for ${name}`}
      title="Actions"
      className="shrink-0 text-muted-foreground"
      onClick={(e) => {
        const at = e.currentTarget.getBoundingClientRect()
        onOpen(matchMedia('(pointer: coarse)').matches ? 'sheet' : { x: at.left, y: at.bottom })
      }}
    >
      <Ellipsis />
    </Button>
  )
}

/** A menu, open at `at`. Keep it on the page once closed (`at` null): it closes with its animation, and "Remind me" goes on from it. */
export function OpenMenu({ model, at, onClose, onRemind }: { model: MenuModel; at: MenuAt; onClose: () => void; onRemind?: (on: boolean) => void }) {
  // "Remind me" picked from the menu at the pointer, which closes as this opens.
  const [remind, setRemindOn] = useState(false)
  const setRemind = (on: boolean) => {
    setRemindOn(on)
    onRemind?.(on)
  }
  return (
    <>
      <MessageSheet
        model={model}
        open={at === 'sheet' || remind}
        view={remind ? 'remind' : 'main'}
        onClose={() => {
          onClose()
          setRemind(false)
        }}
      />
      {at !== 'sheet' && <PointMenu model={model} at={at} onClose={onClose} onView={() => setRemind(true)} />}
    </>
  )
}

function Menu<T extends HTMLElement>({ title, modelOf, onOpen, children }: { title: string; modelOf: (row: T | null) => MenuModel; onOpen?: () => void; children: Row<T> }) {
  const [menu, setMenuAt] = useState<MenuAt>(null)
  const setMenu = (at: MenuAt) => {
    setMenuAt(at)
    if (at) onOpen?.()
  }
  // A web link in the row's text (a to-do's: no other row has one) has its own lines first, as anywhere (link-actions.tsx).
  const [link, setLink] = useState<string | null>(null)
  const ref = useLongPress<T>((a, _target, at) => {
    const href = a?.closest('.md') ? a.getAttribute('href') : null
    setLink(href && /^(https?|mailto):/i.test(href) ? href : null)
    setMenu(menuAt(at))
  })
  const [remind, setRemind] = useState(false)
  const row = modelOf(ref.current)
  const own = link ? linkMenu(link, { openPage: () => {} }) : null
  const model = own ? { ...row, actions: [...own.actions, ...row.actions.map((a) => ({ ...a, group: a.group ?? 'To-do' }))] } : row
  return (
    <>
      {children(
        ref,
        menu !== null || remind,
        <MoreButton
          name={title}
          onOpen={(at) => {
            setLink(null)
            setMenu(at)
          }}
        />,
      )}
      <OpenMenu model={model} at={menu} onClose={() => setMenu(null)} onRemind={setRemind} />
    </>
  )
}
