// ⌃⌘ (Mac) or Ctrl+Alt (Windows, Linux) with a place's letter (lib/go-keys.ts) goes there, from a text box
// too. The two held: true, and components/KeyHints.tsx shows the letters. Before anything else hears the key
// (capture), so it's only that: not typed, nor one of the editor's. With a number: a channel (`onNumber`, false
// when none has it). With SPEAK_KEY: `onSpeak`, false when there's no voice.
import { useEffect, useRef, useState } from 'react'
import { SPEAK_KEY, goTarget } from '#/lib/go-keys'

/** Someone who knows the letter has pressed it by then: no flash of hints. */
export const SHOW_MS = 150

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)

export function useGoKeys(runner: boolean, onGo: (to: string) => void, onNumber: (n: number) => boolean = () => false, onSpeak: () => boolean = () => false): boolean {
  const [shown, setShown] = useState(false)
  const latest = useRef({ runner, onGo, onNumber, onSpeak })
  latest.current = { runner, onGo, onNumber, onSpeak }

  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined
    // The right Alt is AltGr on many keyboards, and Windows says Ctrl+Alt for it: it types € and @.
    let altGr = false
    const isAltGr = (e: KeyboardEvent) => e.key === 'AltGraph' || (e.code === 'AltRight' && !isMac())
    const held = (e: KeyboardEvent) =>
      e.ctrlKey && (isMac() ? e.metaKey && !e.altKey : e.altKey && !e.metaKey && !altGr)
    const hide = () => {
      clearTimeout(soon)
      setShown(false)
    }
    const away = () => {
      altGr = false
      hide()
    }

    const onDown = (e: KeyboardEvent) => {
      if (isAltGr(e)) altGr = true
      if (/^(Shift|Control|Meta|Alt|AltGraph)$/.test(e.key)) {
        // Shift: on its way to "?".
        if (e.repeat || (e.key === 'Shift' && held(e))) return
        hide()
        if (held(e)) soon = setTimeout(() => setShown(true), SHOW_MS)
        return
      }
      hide()
      if (!held(e)) return
      // The key's own letter where the two held make it another character.
      const key = /^[a-z1-9,?/]$/i.test(e.key) ? e.key : (/^(?:Key|Digit)([A-Z1-9])$/.exec(e.code)?.[1] ?? '')
      if (/[1-9]/.test(key)) {
        if (e.shiftKey || (!e.repeat && !latest.current.onNumber(Number(key)))) return
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (key.toLowerCase() === SPEAK_KEY && !e.shiftKey) {
        if (!e.repeat && !latest.current.onSpeak()) return
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const to = e.shiftKey && !/^[?/]$/.test(key) ? null : goTarget(key, latest.current.runner)
      if (!to) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) latest.current.onGo(to)
    }
    const onUp = (e: KeyboardEvent) => {
      if (isAltGr(e)) altGr = false
      if (!held(e)) hide()
    }

    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('pointerdown', hide, true)
    // Another window or tab: the keys' release isn't heard there.
    window.addEventListener('blur', away)
    document.addEventListener('visibilitychange', away)
    return () => {
      clearTimeout(soon)
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('blur', away)
      document.removeEventListener('visibilitychange', away)
    }
  }, [])
  return shown
}
