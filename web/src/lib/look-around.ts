// Look around, in Finish setting up: the steps a new install is shown around with, by doing. Each is done once
// all its parts are, wherever in Nocha they're done (server/look-around.server.ts), or skipped.
export const LOOK_PARTS = {
  channel: [
    { id: 'react', name: 'React to a post' },
    { id: 'todo', name: 'Add a post to To-do' },
    { id: 'reply', name: 'Reply to a post' },
  ],
  explore: [
    { id: 'open', name: 'Open All notes' },
    { id: 'find', name: 'Find a note by its name' },
    { id: 'star', name: 'Tap a note’s star' },
  ],
  // On a computer only (hooks/use-device-steps.ts, useStepHere). Neither leaves the page it's on.
  keys: [
    { id: 'jump', name: 'Press ⌘/Ctrl K to jump to a note or channel' },
    { id: 'letters', name: 'Hold ⌃⌘ (Mac) or Ctrl Alt to see each place’s letter' },
  ],
  section: [{ id: 'section', name: 'Make a section' }],
} as const

export type LookStep = keyof typeof LOOK_PARTS
export type LookPart = (typeof LOOK_PARTS)[LookStep][number]['id']

/** In order. */
export const LOOK = Object.keys(LOOK_PARTS) as LookStep[]
export const isLookStep = (s: unknown): s is LookStep => LOOK.includes(s as LookStep)

/** When you want, in Finish setting up: those of Look around and the optional ones, each of which can be skipped. In order. */
export const WANT = ['channel', 'dm', 'explore', 'keys', 'calendar', 'phone', 'voice', 'section'] as const
export type WantStep = (typeof WANT)[number]
export const isWantStep = (s: unknown): s is WantStep => WANT.includes(s as WantStep)
