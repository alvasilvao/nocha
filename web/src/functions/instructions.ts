// Settings → Instructions (server/instructions.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { instructions, keepInstructions, resetInstructions, restoreInstructions, saveInstructions } from '#/server/instructions.server'

export type { Instructions } from '#/server/instructions.server'

export const getInstructions = createServerFn({ method: 'GET' }).handler(() => instructions())

export const changeInstructions = createServerFn({ method: 'POST' })
  // One over the most it takes is enough for the server to refuse it, never to cut it.
  .validator((x: { text: string; hash: string }) => ({ text: String(x?.text ?? '').slice(0, 30_001), hash: String(x?.hash ?? '') }))
  .handler(({ data }) => saveInstructions(data.text, data.hash))

export const dropMyInstructions = createServerFn({ method: 'POST' })
  .validator((hash: string) => String(hash ?? ''))
  .handler(({ data }) => resetInstructions(data))

export const bringBackInstructions = createServerFn({ method: 'POST' }).handler(() => restoreInstructions())

export const keepMyInstructions = createServerFn({ method: 'POST' }).handler(() => keepInstructions())
