// Who the DM with the default agent is with (lib/dm.ts): its label and icon, for the words around it
// ("Ask Assistant…", "Assistant is answering…").
import { useLoaderData } from '@tanstack/react-router'
import { DEFAULT_AGENT, DM_CHANNEL } from '#/lib/dm'

/** Who the DM is with, by the root loader's channels (the default agent's name before they load). */
export function useAssistant(): { label: string; icon: string } {
  return useLoaderData({
    from: '__root__',
    select: (d) => d?.channels?.find((c) => c.id === DM_CHANNEL)?.dm ?? DEFAULT_AGENT,
  })
}
