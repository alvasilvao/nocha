import type { Settings } from '#/lib/settings'

/** What a part of Settings gets: the settings as shown, and how to change one (shown at once, then saved: use-settings.ts). */
export type SettingsProps = { settings: Settings; change: (patch: Partial<Settings>) => Promise<boolean> }
