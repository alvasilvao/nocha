// Choosing where the notes are (server/notes-place.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { browse, makeFolder, chooseFolder } from '#/server/notes-place.server'

export type { Browse, FolderEntry } from '#/server/notes-place.server'

export const browseFolders = createServerFn({ method: 'GET' })
  .validator((dir: string | undefined) => (dir ? String(dir).slice(0, 1000) : undefined))
  .handler(({ data }) => browse(data))

export const makeNotesFolder = createServerFn({ method: 'POST' })
  .validator((d: { parent: string; name: string }) => ({ parent: String(d.parent ?? ''), name: String(d.name ?? '') }))
  .handler(({ data }) => makeFolder(data.parent, data.name))

export const chooseNotesFolder = createServerFn({ method: 'POST' })
  .validator((dir: string) => String(dir ?? '').slice(0, 1000))
  .handler(({ data }) => chooseFolder(data))
