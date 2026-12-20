// Avatar tints: each channel's hue, picked to stay apart from the others (lib/avatar-hue.ts,
// server/hues.server.ts).
import { describe, expect, it } from 'vitest'
import { freeHue, hashHue } from '#/lib/avatar-hue'
import { db } from '#/server/db.server'
import { fillHues } from '#/server/hues.server'
import { postMessage } from '#/server/messages.server'

const hueOf = (id: string) => db.prepare('SELECT hue FROM channels WHERE id = ?').pluck().get(id) as number | null
const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))

describe('freeHue', () => {
  it('is 0 with nothing taken, then opposite the one taken', () => {
    expect(freeHue([])).toBe(0)
    expect(freeHue([0])).toBe(180)
    expect(freeHue([90])).toBe(270)
  })

  it('takes the middle of the widest gap, the one across 0° included', () => {
    expect(freeHue([0, 120])).toBe(240)
    expect(freeHue([0, 90, 180])).toBe(270)
    expect(freeHue([100, 200, 300])).toBe(20)
  })

  it('keeps sixteen channels at least 22° apart (each new one halves a gap at most)', () => {
    const taken: number[] = []
    for (let i = 0; i < 16; i++) taken.push(freeHue(taken))
    for (let i = 0; i < taken.length; i++)
      for (let j = i + 1; j < taken.length; j++) expect(gap(taken[i], taken[j])).toBeGreaterThanOrEqual(22)
  })
})

describe('hashHue', () => {
  it('is stable and within the wheel', () => {
    expect(hashHue('some-bot')).toBe(hashHue('some-bot'))
    for (const id of ['a', 'study-rust', 'study-swedish', '']) expect(hashHue(id)).toBeGreaterThanOrEqual(0)
    for (const id of ['a', 'study-rust', 'study-swedish', '']) expect(hashHue(id)).toBeLessThan(360)
  })
})

describe('fillHues', () => {
  it('gives a new channel a hue apart from the others, and keeps it', () => {
    postMessage({ channel: 'hue-a', body: 'A' })
    postMessage({ channel: 'hue-b', body: 'B' })
    expect(hueOf('hue-a')).toBeNull()
    fillHues()
    const a = hueOf('hue-a')!
    const b = hueOf('hue-b')!
    expect(a).not.toBeNull()
    expect(gap(a, b)).toBeGreaterThan(0)
    fillHues()
    expect(hueOf('hue-a')).toBe(a)
  })
})
