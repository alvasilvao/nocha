import { useEffect, useRef } from 'react'

/**
 * 💬 at the end of each `### item` heading of a post's rendered markdown (inside `root`): a tap opens
 * the thread with that item quoted. Added to the server-rendered HTML after it's in the page.
 */
export function useItemReplyButtons(root: React.RefObject<HTMLElement | null>, html: string, onReply: ((item: string) => void) | null) {
  const cb = useRef(onReply)
  cb.current = onReply
  useEffect(() => {
    const md = root.current?.querySelector('.md')
    if (!md || !onReply) return
    const added: HTMLElement[] = []
    md.querySelectorAll(':scope > h3').forEach((h) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'item-reply'
      b.title = 'Ask about this'
      b.setAttribute('aria-label', `Ask about ${h.textContent ?? 'this'}`)
      b.textContent = '💬'
      b.dataset.item = h.textContent?.trim() ?? ''
      h.append(b)
      added.push(b)
    })
    const onClick = (e: Event) => {
      const b = (e.target as Element).closest<HTMLElement>('.item-reply')
      if (!b) return
      e.preventDefault()
      e.stopPropagation()
      cb.current?.(b.dataset.item ?? '')
    }
    md.addEventListener('click', onClick)
    return () => {
      md.removeEventListener('click', onClick)
      added.forEach((b) => b.remove())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run when the HTML or the ability to reply changes
  }, [root, html, !!onReply])
}
