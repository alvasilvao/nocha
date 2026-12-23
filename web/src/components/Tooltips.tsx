// Every title="…" in Nocha, shown as Nocha's own bubble rather than the browser's: one listener for
// the whole page, so a title written anywhere (a post's markdown, the note editor) gets it. While the
// mouse is on the element its title is set aside, which is what keeps the browser's from showing.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const DELAY_MS = 400
const GAP = 6

export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; at: DOMRect } | null>(null)
  const bubble = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let held: { el: Element; title: string } | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    // The page may write the title again while it's set aside (a count that changed).
    const watch = new MutationObserver(() => {
      const title = held?.el.getAttribute('title')
      if (!held || !title) return
      held.title = title
      held.el.removeAttribute('title')
      setTip((t) => t && { ...t, text: title })
    })
    const drop = () => {
      clearTimeout(timer)
      watch.disconnect()
      if (held && !held.el.hasAttribute('title')) held.el.setAttribute('title', held.title)
      held = null
      setTip(null)
    }
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const target = e.target as Element
      if (held?.el.contains(target)) {
        // Unless it's on something inside with a title of its own.
        const inner = target.closest('[title]')
        if (!inner || !held.el.contains(inner)) return
      }
      drop()
      const el = target.closest('[title]')
      const title = el?.getAttribute('title')
      if (!el || !title) return
      held = { el, title }
      el.removeAttribute('title')
      watch.observe(el, { attributes: true, attributeFilter: ['title'] })
      timer = setTimeout(() => held && el.isConnected && setTip({ text: held.title, at: el.getBoundingClientRect() }), DELAY_MS)
    }
    const out = (e: PointerEvent) => {
      if (!e.relatedTarget) drop() // left the window
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('pointerout', out)
    document.addEventListener('pointerdown', drop, true)
    document.addEventListener('keydown', drop, true)
    document.addEventListener('scroll', drop, true)
    return () => {
      drop()
      document.removeEventListener('pointerover', over)
      document.removeEventListener('pointerout', out)
      document.removeEventListener('pointerdown', drop, true)
      document.removeEventListener('keydown', drop, true)
      document.removeEventListener('scroll', drop, true)
    }
  }, [])

  // Under the element, over it when there is no room, and never off a side.
  useLayoutEffect(() => {
    const el = bubble.current
    if (!el || !tip) return
    const { width, height } = el.getBoundingClientRect()
    const under = tip.at.bottom + GAP
    el.style.top = `${under + height > window.innerHeight ? tip.at.top - height - GAP : under}px`
    el.style.left = `${Math.max(GAP, Math.min(tip.at.left + (tip.at.width - width) / 2, window.innerWidth - width - GAP))}px`
  }, [tip])

  if (!tip) return null
  return (
    <div
      ref={bubble}
      role="tooltip"
      className="pointer-events-none fixed top-0 left-0 z-[100] w-max max-w-72 rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-pre-line text-background shadow-lg animate-in fade-in-0"
    >
      {tip.text}
    </div>
  )
}
