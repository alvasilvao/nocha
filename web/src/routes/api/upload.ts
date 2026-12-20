// POST /api/upload?name=<file name>: a picture or file pasted, dropped or picked in Nocha (the body
// is the file itself, its Content-Type its type) → saved in the vault's attachments folder
// (server/attachments.server.ts) → { path, name, embed } where embed is the `![[name]]` to put in the
// text. start.ts refuses it from a browser on another site.
import { createFileRoute } from '@tanstack/react-router'
import { MAX_ATTACHMENT, filesChanged, saveAttachment } from '#/server/attachments.server'
import { errorResponse, readBody } from '#/server/http.server'

export const Route = createFileRoute('/api/upload')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const name = new URL(request.url).searchParams.get('name') ?? ''
          const type = request.headers.get('content-type') ?? ''
          const bytes = await readBody(request, MAX_ATTACHMENT, 'Too large (25 MB at most)')
          const saved = saveAttachment(name, type, bytes)
          filesChanged()
          return Response.json({ ...saved, embed: `![[${saved.name}]]` })
        } catch (e) {
          return errorResponse(e, 'upload')
        }
      },
    },
  },
})
