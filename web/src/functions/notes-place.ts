// Choosing where the notes are (server/notes-place.server.ts). Bodies run on the server only.
import { getRequest } from '@tanstack/react-start/server'
import { requireAdmin } from '#/server/management.server'
import { createServerFn } from '@tanstack/react-start'
import { browse, browseHost, chooseDaily, chooseFolder, chooseHost, hostSwitch, makeFolder } from '#/server/notes-place.server'

export type { Browse, FolderEntry, HostBrowse } from '#/server/notes-place.server'

export const browseFolders = createServerFn({ method: 'GET' })
  .validator((dir: string | undefined) => (dir ? String(dir).slice(0, 1000) : undefined))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return browse(data)
  })

export const makeNotesFolder = createServerFn({ method: 'POST' })
  .validator((d: { parent: string; name: string }) => ({ parent: String(d.parent ?? ''), name: String(d.name ?? '') }))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return makeFolder(data.parent, data.name)
  })

export const chooseNotesFolder = createServerFn({ method: 'POST' })
  .validator((dir: string) => String(dir ?? '').slice(0, 1000))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return chooseFolder(data)
  })

/** Where the daily notes are and what they're called (Settings → Notes). */
export const chooseDailyNotes = createServerFn({ method: 'POST' })
  .validator((d: { folder: string; format: string }) => ({ folder: String(d.folder ?? '').slice(0, 500), format: String(d.format ?? '').slice(0, 200) }))
  .handler(({ data }) => chooseDaily(data.folder, data.format))

export const browseHostFolders = createServerFn({ method: 'POST' })
  .validator((dir: string | undefined) => (dir ? String(dir).slice(0, 1000) : undefined))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return browseHost(data)
  })

export const chooseHostFolder = createServerFn({ method: 'POST' })
  .validator((dir: string) => String(dir ?? '').slice(0, 1000))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return chooseHost(data)
  })

export const hostSwitchState = createServerFn({ method: 'GET' }).handler(() => {
  requireAdmin(getRequest())
  return hostSwitch()
})
