// GET /api/file/<path in the vault>: a picture or file kept in the notes (![[name.png]],
// server/attachments.server.ts). Only from inside the vault, never a note or a hidden folder. A
// picture shows in place; anything else downloads. Nothing it serves can run script on Nocha's
// origin (an SVG, a page): it's sandboxed. Sent as a stream, and in parts when asked (Range: the
// iPhone plays a video only so), so a big file never sits whole in memory.
import fs from 'node:fs'
import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import { servableFile, typeOf } from '#/server/attachments.server'

/** Shown in place; anything else is a download. */
const INLINE = /^(image\/|audio\/|video\/|application\/pdf|text\/plain)/

/**
 * Nothing it serves runs script on Nocha's origin: a sandbox. A PDF goes without it (and without
 * default-src, which also blanks Chrome's viewer: checked 2026-12-21): browsers show PDFs in a viewer
 * apart from the page's origin, and nosniff keeps a page named .pdf from being shown as a page.
 */
export function cspOf(type: string) {
  const base = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'"
  return type === 'application/pdf' ? "frame-ancestors 'self'" : `${base}; sandbox`
}

/** One range of `Range: bytes=a-b` (a-, -n too) in a file of `size` bytes; null to send it whole
 *  (several ranges, or one that doesn't read), 'unsatisfiable' past its end. */
export function byteRange(header: string, size: number): { start: number; end: number } | null | 'unsatisfiable' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (!m[1] && !m[2])) return null
  let start: number
  let end: number
  if (!m[1]) {
    // The last n bytes.
    const n = Number(m[2])
    if (n === 0) return 'unsatisfiable'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (m[2] && Number(m[2]) < start) return null
  }
  if (start >= size) return 'unsatisfiable'
  return { start, end }
}

const stream = (file: string, start: number, end: number) =>
  Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream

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
          // Asked each time (a 304 if it's the same), so signing out closes it. Offline: public/sw.js keeps a copy.
          'cache-control': 'private, no-cache',
          'x-content-type-options': 'nosniff',
          'content-security-policy': cspOf(typeOf(file)),
          'accept-ranges': 'bytes',
          // Other sites can't embed it (an <img> there would tell them a file exists, and its size).
          'cross-origin-resource-policy': 'same-origin',
          'referrer-policy': 'same-origin',
        })
        const name = file.slice(file.lastIndexOf('/') + 1)
        if (!INLINE.test(typeOf(file)))
          headers.set('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
        if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
        // A part, if asked for one of this version (If-Range: the version it has).
        const ifRange = request.headers.get('if-range')
        const range = ifRange && ifRange !== etag ? null : request.headers.get('range')
        if (range) {
          const part = byteRange(range, stat.size)
          if (part === 'unsatisfiable') {
            headers.set('content-range', `bytes */${stat.size}`)
            headers.delete('content-length')
            return new Response(null, { status: 416, headers })
          }
          if (part) {
            headers.set('content-range', `bytes ${part.start}-${part.end}/${stat.size}`)
            headers.set('content-length', String(part.end - part.start + 1))
            return new Response(stream(file, part.start, part.end), { status: 206, headers })
          }
        }
        return new Response(stat.size ? stream(file, 0, stat.size - 1) : null, { headers })
      },
    },
  },
})
