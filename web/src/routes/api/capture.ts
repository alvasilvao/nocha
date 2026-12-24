// POST /api/capture: the iPhone Shortcut's way in (server/capture.server.ts). JSON { text, to? } with
// `Authorization: Bearer <capture key>`; answers in words the Shortcut can show. Open to devices that
// haven't signed in (server/request-checks.server.ts): the key is what lets them in.
import { createFileRoute } from '@tanstack/react-router'
import { capture, checkCaptureKey } from '#/server/capture.server'
import { HttpError, readJson } from '#/server/http.server'
import { errorText } from '#/lib/errors'

export const Route = createFileRoute('/api/capture')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          // The key first: nothing of a stranger's is read.
          checkCaptureKey(request.headers.get('authorization'))
          return new Response(capture(await readJson(request, 200_000)))
        } catch (e) {
          if (!(e instanceof HttpError)) console.error('capture:', e)
          return new Response(`Not saved: ${errorText(e)}`, { status: e instanceof HttpError ? e.status : 500 })
        }
      },
    },
  },
})
