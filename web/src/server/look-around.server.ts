// Look around, in Finish setting up (lib/look-around.ts): which of its parts are done, and which steps
// of When you want are skipped. Only a new install is shown around (getting-started.server.ts begins it), and asked to
// write a first note; elsewhere none of that is recorded. Server only.
import { LOOK, LOOK_PARTS } from '#/lib/look-around'
import type { LookPart, LookStep, WantStep } from '#/lib/look-around'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { store, stored } from './settings.server'

const ON = 'setup_look'
const didKey = (part: LookPart | 'write') => `setup_did_${part}`
const skipKey = (step: WantStep) => `setup_skip_${step}`

export const beginLook = () => store(ON, '1')

/** One part done, called where it's done. Kept: a reaction taken off later doesn't undo it. */
export function didLook(part: LookPart | 'write') {
  if (stored(ON) === undefined || stored(didKey(part)) !== undefined) return
  store(didKey(part), '1')
  notify('setup')
}

/** Skips these steps, or (Undo) asks for them again. */
export function skipWant(steps: WantStep[], skip: boolean) {
  for (const s of steps)
    if (skip) store(skipKey(s), '1')
    else stmt('DELETE FROM settings WHERE key = ?').run(skipKey(s))
  notify('setup')
}

export const isSkipped = (step: WantStep) => stored(skipKey(step)) !== undefined

/** Whether a day's note has been written in; null where it's not asked for. */
export const wroteToday = () => (stored(ON) === undefined ? null : stored(didKey('write')) !== undefined)

/** The steps to show, and the parts done. Skipped ones aren't in it. */
export function lookAround(): { steps: { step: LookStep; done: boolean }[]; did: LookPart[] } {
  if (stored(ON) === undefined) return { steps: [], did: [] }
  const did = LOOK.flatMap((s) => LOOK_PARTS[s].map((p) => p.id)).filter((id) => stored(didKey(id)) !== undefined)
  const steps = LOOK.filter((s) => !isSkipped(s)).map((step) => ({ step, done: LOOK_PARTS[step].every((p) => did.includes(p.id)) }))
  return { steps, did }
}
