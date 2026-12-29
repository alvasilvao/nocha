// The menu of a link in a note's text, edited or only read (a right-click, or a long-press on a phone): text-link-menu.tsx.
// Anywhere else in the text the browser's menu stays (paste, spelling), and holding selects.
import { useState } from 'react'
import { OpenMenu, menuAt } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import { LinkMenuModel, linkAt } from '#/components/text-link-menu'
import type { LinkSession, PressedLink } from '#/components/text-link-menu'
import { useLongPress } from '#/hooks/use-long-press'

export function NoteLinkMenu({ s = {}, children }: { s?: LinkSession; children: React.ReactNode }) {
  // The one pressed stays while its menu closes.
  const [pressed, setPressed] = useState<{ link: PressedLink; n: number } | null>(null)
  const [at, setAt] = useState<MenuAt>(null)
  const ref: React.RefObject<HTMLDivElement | null> = useLongPress<HTMLDivElement>(
    (_link, target, point) => {
      const link = target && linkAt(target)
      if (!link) return
      // What's typed is saved first: renaming the note rewrites the link in this one's file.
      void s.flush?.()
      setPressed((p) => ({ link, n: (p?.n ?? 0) + 1 }))
      setAt(menuAt(point))
    },
    // Lit is the wrapper (nothing to see): the editor keeps its own elements as it made them.
    (target): Element | null => (linkAt(target) ? ref.current : null),
  )
  return (
    <>
      <div ref={ref} className="note-links contents">
        {children}
      </div>
      {pressed && (
        <LinkMenuModel key={pressed.n} pressed={pressed.link} s={s}>
          {(model) => <OpenMenu model={model} at={at} onClose={() => setAt(null)} />}
        </LinkMenuModel>
      )}
    </>
  )
}
