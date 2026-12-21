// GET /pair?code=…: adding this device, from a pairing link (server/auth.server.ts): it makes a passkey.
import { createFileRoute } from '@tanstack/react-router'
import { pairPage } from '#/server/auth-pages.server'
import { deviceName, pairCodeValid } from '#/server/auth.server'

export const Route = createFileRoute('/pair')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const code = new URL(request.url).searchParams.get('code') ?? ''
        return pairPage(code, pairCodeValid(code), deviceName(request.headers.get('user-agent')))
      },
    },
  },
})
