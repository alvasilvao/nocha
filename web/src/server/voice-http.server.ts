// Shared by the /api/voice/* routes: reads the WAV a page sends and checks who sent it.
import { readBody } from '#/server/http.server'
import { isCrossSite } from '#/server/request-checks.server'
import { MAX_BYTES, VoiceError } from '#/server/voice.server'

/**
 * The body must be `Content-Type: audio/wav`. A page on another site can't send that type to Nocha
 * without a CORS preflight, which Nocha never answers, so it can't spend the Meta key. Browsers
 * also say where a request came from (Sec-Fetch-Site, else Origin): only Nocha itself (or curl, which
 * sends neither). start.ts checks the same for every write; this keeps the routes safe on their own.
 */
export async function readWav(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('audio/wav')) throw new VoiceError('send audio/wav', 415)
  if (isCrossSite(request)) throw new VoiceError('not from Nocha', 403)
  return readBody(request, MAX_BYTES, 'Recording too long (max 10 minutes)')
}

/**
 * For the live routes: a custom header (which, like audio/wav, a page on another site can't send to
 * Nocha without a preflight) and where the browser says the request came from.
 */
export function checkCaller(request: Request) {
  if (request.headers.get('x-nocha-voice') !== '1') throw new VoiceError('missing X-Nocha-Voice', 403)
  if (isCrossSite(request)) throw new VoiceError('not from Nocha', 403)
}
