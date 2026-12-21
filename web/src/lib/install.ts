// The browser's own Install (Chrome and Edge, on Android and computers): it says once, soon after the page
// loads, that Nocha can be installed, so it's kept here until someone asks (components/DeviceSetup.tsx).
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let event: InstallEvent | null = null
const listeners = new Set<() => void>()
const set = (e: InstallEvent | null) => {
  event = e
  for (const f of listeners) f()
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    set(e as InstallEvent)
  })
  window.addEventListener('appinstalled', () => set(null))
}

export const canInstall = () => event !== null
export const onInstallable = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
/** Asks (from a tap); true when it was installed. */
export async function install() {
  const e = event
  if (!e) return false
  set(null) // it can be asked once
  await e.prompt()
  return (await e.userChoice).outcome === 'accepted'
}
