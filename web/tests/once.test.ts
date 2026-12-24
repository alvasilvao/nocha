// A change sent twice, because its answer never came, is made once (server/once.server.ts).
import { expect, it, vi } from 'vitest'
import { keyFrom, markSent, once, wasSent } from '#/server/once.server'
import { db } from '#/server/db.server'

it('makes a change once per key and gives the same answer again', async () => {
  const change = vi.fn(async () => ({ id: change.mock.calls.length }))
  const both = await Promise.all([once('key-00001', change), once('key-00001', change)])
  expect([...both, await once('key-00001', change)]).toEqual([{ id: 1 }, { id: 1 }, { id: 1 }])
  expect(await once('key-00002', change)).toEqual({ id: 2 })
  expect(await once(undefined, change)).toEqual({ id: 3 })
  expect(await once(undefined, change)).toEqual({ id: 4 })
})

it('one that failed can be tried again', async () => {
  let n = 0
  const bad = () => {
    if (n++ === 0) throw new Error('disk')
    return n === 2 ? { ok: false } : { ok: true, n }
  }
  await expect(once('key-00003', bad)).rejects.toThrow('disk')
  expect(await once('key-00003', bad)).toEqual({ ok: false })
  expect(await once('key-00003', bad)).toEqual({ ok: true, n: 3 })
  expect(await once('key-00003', bad)).toEqual({ ok: true, n: 3 })
})

it('forgets old ones, and takes only keys', () => {
  markSent('key-00004')
  db.prepare("UPDATE sent_changes SET at = 1 WHERE key = 'key-00004'").run()
  expect(wasSent('key-00004')).toBe(true)
  markSent('key-00005')
  expect([wasSent('key-00004'), wasSent('key-00005'), wasSent(undefined)]).toEqual([false, true, false])
  expect([keyFrom('short'), keyFrom({}), keyFrom("x'; --12345"), keyFrom('0123456789abcdef')]).toEqual([undefined, undefined, undefined, '0123456789abcdef'])
})
