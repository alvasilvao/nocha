// The capture key, for Settings → Phone & devices (server/capture.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { address } from '#/server/access.server'
import { captureKeyMade, makeCaptureKey, removeCaptureKey } from '#/server/capture.server'

export const getCapture = createServerFn({ method: 'GET' }).handler(async () => ({ made: captureKeyMade(), address: address() }))
export const newCaptureKey = createServerFn({ method: 'POST' }).handler(async () => ({ key: makeCaptureKey() }))
export const dropCaptureKey = createServerFn({ method: 'POST' }).handler(async () => {
  removeCaptureKey()
  return { ok: true }
})
