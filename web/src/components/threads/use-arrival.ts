import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { ThreadPage } from '#/functions/threads'
import { flashLine, lineIn, messageAt } from '#/lib/post-line'

/** Where an open thread is scrolled to: on arrival, and as replies come in. `top`: its post; `end`: under its last reply. */
export function useArrival({
  replies,
  newAfter,
  openItem,
  reveal,
  top,
  end,
}: {
  replies: ThreadPage['replies']
  /** The read marker before this visit. */
  newAfter: number
  /** The item asked about, when opened from its 💬. */
  openItem: string | null
  /** The message a link opened it at, beside a page: m<id>, or m<id>/<line>. */
  reveal?: string
  top: React.RefObject<HTMLElement | null>
  end: React.RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  // Arrive at the start of a linked reply (#m<id>), else of the first new one, else of the last
  // one (answers are often longer than the screen: their start, not their end); no replies, the post
  // (the item asked about, when opened from its 💬).
  useEffect(() => {
    const linked = messageAt(reveal)
    // The post has no id of its own in here (its channel may be beside it, with the same one).
    const box = linked && (replies.some((r) => r.id === linked.id) ? end.current?.parentElement?.querySelector(`#m${linked.id}`) : top.current)
    const line = box && linked.line ? lineIn(box, linked.line) : null
    if (line) flashLine(line)
    const target = box ?? (/^#m\d+$/.test(window.location.hash) ? document.getElementById(window.location.hash.slice(1)) : null)
    const at = replies.find((r) => r.id > newAfter && r.author !== 'me') ?? replies.at(-1)
    const item = openItem
      ? Array.from(top.current?.querySelectorAll<HTMLElement>('.md > h3') ?? []).find((h) => h.textContent?.trim() === openItem)
      : undefined
    if (item) item.style.scrollMarginTop = 'calc(var(--pane-header) + 2.5rem)'
    const start = target ?? (at ? document.getElementById(`m${at.id}`) : (item ?? top.current))
    const go = () => (line ? line.scrollIntoView({ block: 'center' }) : start?.scrollIntoView({ block: 'start' }))
    go()
    // Stay there while the page settles (the router's scroll reset comes after this effect, more
    // than once on a phone, and pictures load), until I scroll myself (as in ChannelRoute.tsx).
    const unsub = router.subscribe('onRendered', go)
    const list = end.current?.parentElement
    const settle = list ? new ResizeObserver(go) : null
    if (list) settle!.observe(list)
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    const stop = () => {
      unsub()
      settle?.disconnect()
      for (const e of events) window.removeEventListener(e, stop, true)
    }
    for (const e of events) window.addEventListener(e, stop, true)
    const timer = setTimeout(stop, 2500)
    return () => {
      stop()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival, and at another line of the same thread
  }, [reveal])
  // A new answer (or my reply) while open: follow it down.
  const count = useRef(replies.length)
  useEffect(() => {
    if (replies.length > count.current) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    count.current = replies.length
  }, [replies.length, end])
}
