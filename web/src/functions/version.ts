// Which Nocha is running (Settings → About).
import { createServerFn } from '@tanstack/react-start'
import { nochaVersion } from '#/server/version.server'

export type { NochaVersion } from '#/server/version.server'

export const getNochaVersion = createServerFn({ method: 'GET' }).handler(async () => nochaVersion())
