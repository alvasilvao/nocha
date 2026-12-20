/**
 * Avatar tints (components/IconTile.tsx). Each channel has its own hue, stored in channels.hue and
 * picked when the channel is created (freeHue: the middle of the widest gap left on the colour
 * wheel), so channels stay apart however many there are; a hash of the id couldn't promise that.
 * The channel's bot has the channel's id, so its avatar and the channel's tile share the hue.
 * Any other id (a bot that isn't a channel) falls back to hashHue.
 */

/** The hue (0–359) in the middle of the widest gap between `taken` hues; 0 when none is taken. */
export function freeHue(taken: number[]): number {
  const hs = [...new Set(taken.map((h) => ((Math.round(h) % 360) + 360) % 360))].sort((a, b) => a - b)
  if (!hs.length) return 0
  let best = { from: hs[hs.length - 1], gap: hs[0] + 360 - hs[hs.length - 1] } // the gap across 0°
  for (let i = 1; i < hs.length; i++) {
    const gap = hs[i] - hs[i - 1]
    if (gap > best.gap) best = { from: hs[i - 1], gap }
  }
  return Math.round(best.from + best.gap / 2) % 360
}

/** A stable hue (0–359) from an id, for ids with no stored hue. */
export function hashHue(id: string): number {
  // FNV-1a, then murmur3's finalizer to mix the bits (FNV alone spreads similar short ids badly).
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) % 360
}
