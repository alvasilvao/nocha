// The settings chosen in Settings (server/settings.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { readSettings, saveSettings } from '#/server/settings.server'
import { timeZone } from '#/server/paths.server'
import { setTimeZone } from '#/server/time-zone.server'
import { checkUpdate } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

export const getSettings = createServerFn({ method: 'GET' }).handler(async (): Promise<Settings> => readSettings())

export const updateSettings = createServerFn({ method: 'POST' })
  .validator(checkUpdate)
  .handler(async ({ data }) => {
    saveSettings(data)
    return { ok: true }
  })

/** The time zone Nocha is in (server/time-zone.server.ts). */
export const getTimeZone = createServerFn({ method: 'GET' }).handler(() => timeZone())

export const chooseTimeZone = createServerFn({ method: 'POST' })
  .validator((zone: string) => String(zone ?? '').slice(0, 100))
  .handler(({ data }) => setTimeZone(data))
