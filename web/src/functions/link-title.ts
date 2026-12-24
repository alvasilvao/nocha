// The name for a link just pasted (lib/paste-link.ts). The body runs on the server only.
import { createServerFn } from '@tanstack/react-start'
import { titleFor } from '#/server/link-titles.server'

/** A POST: it makes Nocha fetch the page, which no other site may cause. */
export const getLinkTitle = createServerFn({ method: 'POST' })
  .validator((url: string) => String(url).slice(0, 4000))
  .handler(async ({ data }) => ({ title: await titleFor(data) }))
