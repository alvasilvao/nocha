// GET /api/file/<path in the vault>: a picture or file kept in the notes (![[name.png]],
// server/attachments.server.ts). Only from inside the vault, never a note or a hidden folder. A
// picture shows in place; anything else downloads. Nothing it serves can run script on Nocha's
// origin (an SVG, a page): it's sandboxed.
import fs from 'node:fs'
import { createFileRoute } from '@tanstack/react-router'
import { servableFile, typeOf } from '#/server/attachments.server'

/** Shown in place; anything else is a download. */
const INLINE = /^(image\/|audio\/|video\/|application\/pdf|text\/plain)/

export const Route = createFileRoute('/api/file/$')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const rel = String(params._splat ?? '')
          .split('/')
          .map((s) => {
            try {
              return decodeURIComponent(s)
            } catch {
              return '\u0000'
            }
          })
          .join('/')
        const file = rel.includes('\u0000') ? null : servableFile(rel)
        if (!file) return new Response('Not found', { status: 404 })
        const stat = fs.statSync(file)
        const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`
        const headers = new Headers({
          'content-type': typeOf(file),
          'content-length': String(stat.size),
          etag,
          'cache-control': 'private, max-age=86400',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'self'",
          // Other sites can't embed it (an <img> there would tell them a file exists, and its size).
          'cross-origin-resource-policy': 'same-origin',
          'referrer-policy': 'same-origin',
        })
        const name = file.slice(file.lastIndexOf('/') + 1)
        if (!INLINE.test(typeOf(file)))
          headers.set('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
        if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
        return new Response(fs.readFileSync(file), { headers })
      },
    },
  },
})
