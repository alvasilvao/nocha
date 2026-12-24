/** A key for one change, sent with it each time it's sent: Nocha makes it once (server/once.server.ts). */
export function changeKey() {
  // randomUUID is only there on https and localhost.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}
