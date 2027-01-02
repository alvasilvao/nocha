/** A key for one change, sent with it each time it's sent: Nocha makes it once (server/once.server.ts). */
export function changeKey() {
  // randomUUID is only there on https and localhost.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The key for what's sent from a box: the same one while the same words are sent again (the answer never came, so Nocha may
 * have them already), another once they're sent.
 */
export function sendKeys() {
  let last: { words: string; key: string } | null = null
  return {
    of: (words: string) => (last?.words === words ? last : (last = { words, key: changeKey() })).key,
    sent: () => void (last = null),
  }
}
