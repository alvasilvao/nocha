// What's typed in a box and not sent, kept in this browser: a reload (an update, the phone dropping the page)
// doesn't empty it. The boxes with one name share their text. Browser only (empty on the server).
import { spaceKey } from '#/lib/space'
import { useCallback, useSyncExternalStore } from 'react'
import { keepLocal } from '#/lib/keep-local'

const PREFIX = spaceKey('kept-text:')
const texts = new Map<string, string>()
const watchers = new Set<() => void>()

export function keptText(name: string) {
  let t = texts.get(name)
  if (t === undefined) {
    try {
      t = localStorage.getItem(PREFIX + name) ?? ''
    } catch {
      t = ''
    }
    texts.set(name, t)
  }
  return t
}

export function setKeptText(name: string, next: string | ((t: string) => string)) {
  const t = typeof next === 'function' ? next(keptText(name)) : next
  texts.set(name, t)
  if (t) keepLocal(PREFIX + name, t)
  else
    try {
      localStorage.removeItem(PREFIX + name)
    } catch {}
  for (const w of watchers) w()
}

const watch = (f: () => void) => {
  watchers.add(f)
  return () => void watchers.delete(f)
}

/** As useState(''), kept. */
export function useKeptText(name: string) {
  const text = useSyncExternalStore(watch, () => keptText(name), () => '')
  const set = useCallback((next: string | ((t: string) => string)) => setKeptText(name, next), [name])
  return [text, set] as const
}
