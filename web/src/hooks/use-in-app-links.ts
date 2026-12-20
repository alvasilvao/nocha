import { useEffect } from 'react'
import { isStandalone } from '#/lib/viewport'

/**
 * In the Home Screen app, links to other sites open in iOS's in-app browser sheet (with Done to come
 * back) instead of switching to Safari. iOS sends a `target="_blank"` link to Safari, but shows a
 * plain link that leaves Nocha in its sheet, over the app. So just before such a link opens,
 * this drops its target. In a browser tab links keep opening a new tab.
 *
 * It works on every link, the ones rendered on the server (notes, to-dos) included.
 */
export function useInAppLinks() {
  useEffect(() => {
    if (!isStandalone()) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[target="_blank"]')
      if (!(a instanceof HTMLAnchorElement)) return
      if (!/^https?:$/.test(a.protocol) || a.origin === location.origin) return
      a.removeAttribute('target')
    }
    // Capture: before anything else sees the click, and well before the browser follows the link.
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
}
