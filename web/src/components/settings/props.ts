import type { Settings } from '#/lib/settings'

/** What a part of Settings gets: the settings as shown, and how to change one (applied at once, then saved). */
export type SettingsProps = { settings: Settings; change: (patch: Partial<Settings>) => Promise<void> }
