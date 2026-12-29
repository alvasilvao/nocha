// How Finish setting up last looked on this device (hooks/use-device-steps.ts), in a cookie: only the device knows whether
// it's folded, or notifications are off, and the page the server sends has the list as it will be, so nothing under it moves.
export const DEVICE_WORDS = ['folded', 'later', 'keys', 'home', 'push'] as const
/** folded, later: put so here; keys: a computer; home, push: the device's own steps it still shows. */
export type DeviceWord = (typeof DEVICE_WORDS)[number]

const NAME = 'nocha-setup-look'
const YEAR_S = 365 * 24 * 3600

/** From a request's cookies; null on a device that hasn't said yet. */
export function deviceSetup(cookies: string | null): DeviceWord[] | null {
  const value = cookies?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${NAME}=`))?.slice(NAME.length + 1)
  if (value === undefined) return null
  const words = value.split('.')
  return DEVICE_WORDS.filter((w) => words.includes(w))
}

/** Browser only. */
export function keepDeviceSetup(words: DeviceWord[]) {
  document.cookie = `${NAME}=${words.join('.')}; path=/; max-age=${YEAR_S}; samesite=lax`
}
