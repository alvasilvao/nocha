// What the page makes of a failure (lib/errors.ts): Nocha not answering (offline, restarting) or
// something that went wrong in it.
import { describe, expect, it } from 'vitest'
import { UNAVAILABLE_TEXT, errorText, isUnavailable } from '#/lib/errors'

describe('isUnavailable', () => {
  it('knows Nocha not answering', () => {
    expect(isUnavailable(new Error('NOCHA_UNAVAILABLE:down'))).toBe(true)
    expect(isUnavailable(new TypeError('Failed to fetch'))).toBe(true)
    expect(isUnavailable(new TypeError('Load failed'))).toBe(true) // Safari
    expect(isUnavailable(new Error('Invariant failed'))).toBe(true) // a 502 with no content type
    expect(isUnavailable(new Error('<html><body>Bad Gateway</body></html>'))).toBe(true)
    expect(isUnavailable(new Error('502 Bad Gateway'))).toBe(true)
  })
  it('leaves other failures alone', () => {
    expect(isUnavailable(new Error('No such message'))).toBe(false)
    expect(isUnavailable(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false)
    expect(isUnavailable('Failed to fetch')).toBe(false)
  })
})

describe('errorText', () => {
  it('says Nocha can’t be reached, in place of the raw failure', () => {
    expect(errorText(new TypeError('Load failed'))).toBe(UNAVAILABLE_TEXT)
    expect(errorText(new Error('That line is no longer a to-do'))).toBe('That line is no longer a to-do')
    expect(errorText('plain')).toBe('plain')
  })
})
