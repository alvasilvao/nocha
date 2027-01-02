// Work on someone else's text (a post, a saved page, a calendar) that a text made for it could keep going for minutes, or
// for ever, with nothing else answered meanwhile. Server only.
import vm from 'node:vm'

const g = globalThis as unknown as { __nochaLimited?: () => unknown }
const script = new vm.Script('__nochaLimited()')

/**
 * What `fn` returns; throws when it isn't done after `ms`. Nothing in it may wait, or write. It's stopped where it is, its
 * `finally`s not run: what they'd put back, the caller does.
 */
export function limited<T>(ms: number, fn: () => T): T {
  const outer = g.__nochaLimited
  g.__nochaLimited = fn
  try {
    return script.runInThisContext({ timeout: ms }) as T
  } finally {
    g.__nochaLimited = outer
  }
}
