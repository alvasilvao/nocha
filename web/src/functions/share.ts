// Nocha's address, for the iPhone Shortcut's steps (components/ShareShortcut.tsx). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { address } from '#/server/address.server'

export const getShareAddress = createServerFn({ method: 'GET' }).handler(async () => ({ address: address() }))
