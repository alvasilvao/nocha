// @vitest-environment happy-dom
// Which taps are timed on the device (lib/perf.ts).
import { expect, it, vi } from 'vitest'
import type { AnyRouter } from '@tanstack/react-router'
import { measureMic, startPerfLog } from '#/lib/perf'

it('times a tap on a button, by its name for the timings, not one in text being written already', async () => {
  const sent = vi.fn(async (_url: string, _o: { body: string }) => new Response())
  vi.stubGlobal('fetch', sent)
  document.body.innerHTML = '<button data-perf="+ record">x</button><div contenteditable="true" tabindex="0"><p>text</p></div><i id="status"></i>'
  const stop = startPerfLog({ subscribe: () => () => {} } as unknown as AnyRouter)
  const status = document.querySelector('#status')!
  const tap = async (el: Element, says: string) => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    status.textContent = says
    await new Promise((r) => setTimeout(r, 60))
  }
  const text = document.querySelector<HTMLElement>('[contenteditable]')!
  await tap(document.querySelector('button')!, 'a')
  await tap(text.querySelector('p')!, 'b') // this one puts the cursor there
  text.focus()
  await tap(text.querySelector('p')!, 'Saved')
  measureMic('microphone opens (wait)', performance.now())
  stop()
  vi.unstubAllGlobals()
  const all = sent.mock.calls.flatMap(([, o]) => JSON.parse(o.body) as { kind: string; what?: string }[])
  expect(all.filter((e) => e.kind === 'tap').map((e) => e.what)).toEqual(['+ record', expect.any(String)])
  expect(all.find((e) => e.kind === 'mic')?.what).toBe('microphone opens (wait)')
})
