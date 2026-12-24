// The iPhone Shortcut's way in (server/capture.server.ts).
import { describe, expect, it } from 'vitest'
import { capture, checkCaptureKey, makeCaptureKey, removeCaptureKey } from '#/server/capture.server'
import { db } from '#/server/db.server'
import { isOpen } from '#/server/request-checks.server'

describe('the capture key', () => {
  it('lets in only the key made last, kept hashed', () => {
    expect(() => checkCaptureKey('Bearer x')).toThrow(/capture key/)
    const old = makeCaptureKey()
    const key = makeCaptureKey()
    expect(() => checkCaptureKey(`Bearer ${key}`)).not.toThrow()
    for (const bad of [`Bearer ${old}`, key, null, 'Bearer ']) expect(() => checkCaptureKey(bad)).toThrow(/capture key/)
    expect(JSON.stringify(db.prepare('SELECT * FROM settings').all())).not.toContain(key)
    removeCaptureKey()
    expect(() => checkCaptureKey(`Bearer ${key}`)).toThrow(/capture key/)
  })

  it('opens only the capture route to a device not signed in', () => {
    expect(isOpen('/api/capture')).toBe(true)
    expect(isOpen('/api/capture/x')).toBe(false)
  })
})

describe('capture', () => {
  it('puts a link on Read later and words in today, unless told where', () => {
    expect(capture({ text: 'https://example.com/shortcut' })).toBe('Saved to Read later')
    expect(capture({ text: 'buy oat milk' })).toBe('Added to today')
    expect(capture({ text: 'call the bank', to: 'task' })).toBe('Added to To-do')
    expect(() => capture({ text: 'words', to: 'later' })).toThrow(/takes a link/)
    expect(() => capture({ text: '  ' })).toThrow(/Nothing/)
  })
})
