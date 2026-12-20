// Reading request bodies and answering with errors, for the /api routes. Server only.
import { errorText } from '#/lib/errors'

/** An error that is the caller's to fix, answered with its own status and message. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** A request body over its limit (413). */
export class TooLarge extends HttpError {
  constructor(message = 'Too large') {
    super(message, 413)
  }
}

/**
 * The request body, refused (413) once it passes `max` bytes: checked as it arrives, so a body sent
 * without Content-Length (chunked) can't fill memory before the size is known.
 */
export async function readBody(request: Request, max: number, tooBig = 'Too large') {
  if (Number(request.headers.get('content-length') ?? 0) > max) throw new TooLarge(tooBig)
  if (!request.body) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = request.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel().catch(() => {})
      throw new TooLarge(tooBig)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, size)
}

/**
 * A JSON body, at most `max` bytes. The type must be exactly application/json: a substring check
 * would let `text/plain; x=application/json` through, which a page on another site can send without
 * a CORS preflight.
 */
export async function readJson(request: Request, max: number, tooBig?: string): Promise<unknown> {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') throw new HttpError('send JSON', 415)
  const text = (await readBody(request, max, tooBig)).toString('utf8')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError('body is not JSON', 400)
  }
}

/**
 * An error as a JSON answer: an HttpError with its own status; anything else with `status` (500,
 * Nocha's own failure, is logged under `label`; give 400 when any other error means a bad request).
 */
export function errorResponse(e: unknown, label: string, status = 500) {
  const message = errorText(e)
  if (e instanceof HttpError) return Response.json({ error: message }, { status: e.status })
  if (status >= 500) console.error(`${label}:`, e)
  return Response.json({ error: message }, { status })
}
