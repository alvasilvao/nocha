// Which of a note's to-do sections (`## To do`, `## Done`) are folded to their heading, on this device: the
// same in every note. Done is, until it's opened once. The files know nothing of it.
import type { TodoSection } from '#/lib/tidy-todos'

type Kind = TodoSection['kind']
const KEY = 'nocha-folded-sections'
/** Before anything was folded or opened on this device. */
const FIRST: Kind = 'done'
const listeners = new Set<() => void>()
let folded: ReadonlySet<Kind> | null = null

function read(): ReadonlySet<Kind> {
  try {
    return new Set((localStorage.getItem(KEY) ?? FIRST).split(',').filter((k): k is Kind => k === 'open' || k === 'done'))
  } catch {
    return new Set([FIRST])
  }
}

export const foldedSections = () => (folded ??= read())

export function toggleSection(kind: Kind) {
  const next = new Set(foldedSections())
  if (!next.delete(kind)) next.add(kind)
  folded = next
  try {
    localStorage.setItem(KEY, [...next].join(','))
  } catch {} // storage blocked: until the page is loaded again
  for (const l of listeners) l()
}

export function onSectionFolds(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}
