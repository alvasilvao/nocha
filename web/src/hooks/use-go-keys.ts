// ⌘/Ctrl+G then a letter (lib/go-keys.ts), and when the key hints show (components/KeyHints.tsx):
// - 'held': ⌘/Ctrl held by itself a moment, not on its way to a shortcut, a click or a zoom.
// - 'armed': then G, still held. The letters wait for it to be let go: ⌘T and ⌘N are the browser's.
// - 'go': let go after G, the letter awaited.
import { useEffect, useRef, useState } from 'react'
import { GO_WINDOW_MS, goTarget } from '#/lib/go-keys'

export type HintPhase = 'held' | 'armed' | 'go' | null

export const HOLD_MS = 500
/** Someone who knows the letter has pressed it by then: no flash of hints. */
const GO_HINT_MS = 250

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export function useGoKeys(runner: boolean, onGo: (to: string) => void): HintPhase {
  const [phase, setPhase] = useState<HintPhase>(null)
  const latest = useRef({ runner, onGo })
  latest.current = { runner, onGo }

  useEffect(() => {
    let now: HintPhase = null
    let gAt = 0
    let letGo = false // G pressed: letting go of ⌘/Ctrl starts the wait for the letter
    let soon: ReturnType<typeof setTimeout> | undefined
    let end: ReturnType<typeof setTimeout> | undefined
    const show = (p: HintPhase) => setPhase((now = p))
    const reset = () => {
      clearTimeout(soon)
      clearTimeout(end)
      gAt = 0
      letGo = false
      if (now) show(null)
    }

    const onDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (/^(Shift|Control|Meta|Alt)$/.test(e.key)) {
        if (e.repeat || gAt) return
        // With another modifier, or that one's repeat: on its way to something else.
        reset()
        if (e.key === (isMac() ? 'Meta' : 'Control') && !e.shiftKey && !e.altKey) soon = setTimeout(() => show('held'), HOLD_MS)
        return
      }
      const armed = Date.now() - gAt < GO_WINDOW_MS
      const shown = now
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        e.stopImmediatePropagation()
        reset()
        gAt = Date.now()
        letGo = true
        if (shown === 'held' || shown === 'armed') show('armed')
        return
      }
      reset()
      const to = armed && !mod && !e.altKey && !e.repeat ? goTarget(e.key, latest.current.runner) : null
      // Esc puts the letters away, and does nothing else.
      if (!to && !(shown === 'go' && e.key === 'Escape')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (to) latest.current.onGo(to)
    }

    const onUp = (e: KeyboardEvent) => {
      if ((e.key !== 'Control' && e.key !== 'Meta') || e.metaKey || e.ctrlKey) return
      if (!letGo) {
        // The letters may be up already: a second ⌘/Ctrl doesn't put them away.
        if (now !== 'go') clearTimeout(soon)
        if (now === 'held') show(null)
        return
      }
      const shown = now
      reset()
      gAt = Date.now()
      if (shown) show('go')
      else soon = setTimeout(() => show('go'), GO_HINT_MS)
      end = setTimeout(reset, GO_WINDOW_MS)
    }

    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    // A click, a zoom with the wheel, another window or tab (the key's release isn't heard there).
    window.addEventListener('pointerdown', reset, true)
    window.addEventListener('wheel', reset, { capture: true, passive: true })
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    return () => {
      clearTimeout(soon)
      clearTimeout(end)
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('pointerdown', reset, true)
      window.removeEventListener('wheel', reset, true)
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [])
  return phase
}
