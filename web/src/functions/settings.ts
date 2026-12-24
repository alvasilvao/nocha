// The settings chosen in Settings (server/settings.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { readSettings, saveSettings } from '#/server/settings.server'
import { checkUpdate } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

export const getSettings = createServerFn({ method: 'GET' }).handler(async (): Promise<Settings> => readSettings())

export const updateSettings = createServerFn({ method: 'POST' })
  .validator(checkUpdate)
  .handler(async ({ data }) => {
    saveSettings(data)
    return { ok: true }
  })
