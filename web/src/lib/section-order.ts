// The order of the side panel's sections: mine (server/sections.server.ts) and Nocha's, in one list of ids.

/** Nocha's own, by id (mine start at 1). */
export const STARRED = 0
export const CHANNELS = -1
export const DMS = -2
const NOCHAS = [STARRED, CHANNELS, DMS]

/**
 * Every section's id in the order saved. One of mine that's not in it (a new one) goes after the last of mine, or first;
 * with nothing saved, mine are above Nocha's.
 */
export function sectionOrder(saved: number[], mine: number[]): number[] {
  const order = [...new Set(saved)].filter((id) => NOCHAS.includes(id) || mine.includes(id))
  const added = mine.filter((id) => !order.includes(id))
  const last = order.filter((id) => id > 0).at(-1)
  order.splice(last === undefined ? 0 : order.indexOf(last) + 1, 0, ...added)
  return [...order, ...NOCHAS.filter((id) => !order.includes(id))]
}
