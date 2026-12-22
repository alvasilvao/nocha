// A to-do's tick shows as soon as it's tapped, while Nocha writes its note and the page reloads.
import { useRef, useState } from 'react'

/**
 * `done` as the page has it, or what was just tapped while `save` is going. `save` should end after
 * the page's data has reloaded: from then on the data says (so a tick Nocha refused goes back).
 * A tap while one is being saved does nothing (undefined).
 */
export function useInstantDone(done: boolean) {
  const [want, setWant] = useState<boolean | null>(null)
  const going = useRef(false)
  const tick = async <T>(to: boolean, save: () => T | Promise<T>): Promise<T | undefined> => {
    if (going.current) return
    going.current = true
    setWant(to)
    try {
      return await save()
    } finally {
      going.current = false
      setWant(null)
    }
  }
  return [want ?? done, tick] as const
}
